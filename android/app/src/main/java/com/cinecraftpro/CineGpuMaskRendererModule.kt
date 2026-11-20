package com.cinecraftpro

import android.opengl.EGL14
import android.opengl.EGLConfig
import android.opengl.EGLContext
import android.opengl.EGLDisplay
import android.opengl.EGLSurface
import android.opengl.GLES20
import android.util.Base64
import com.facebook.react.bridge.*
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.FloatBuffer
import java.util.concurrent.Executors

class CineGpuMaskRendererModule(context: ReactApplicationContext) : ReactContextBaseJavaModule(context), android.content.ComponentCallbacks2 {
  init { context.registerComponentCallbacks(this) }
  override fun getName() = "CineGpuMaskRenderer"
  private val executor = Executors.newSingleThreadExecutor()
  private var eglDisplay:EGLDisplay = EGL14.EGL_NO_DISPLAY
  private var eglConfig:EGLConfig? = null
  private var eglContext:EGLContext = EGL14.EGL_NO_CONTEXT
  private var eglSurface:EGLSurface = EGL14.EGL_NO_SURFACE
  private var surfaceWidth=0
  private var surfaceHeight=0
  private var program=0
  // Reused for every frame at a stable output/mask size; owned by the single GL executor.
  private val pooledTextures=IntArray(3)
  private var pooledFramebuffer=0
  private var pooledWidth=0
  private var pooledHeight=0
  private var pooledMaskWidth=0
  private var pooledMaskHeight=0
  private var vertexBuffer:FloatBuffer?=null
  private var positionAttribute=-1
  private var texCoordAttribute=-1
  private var sourceUniform=-1
  private var maskUniform=-1
  private var gradeUniform=-1
  private var lookUniform=-1
  private var invertUniform=-1
  private val vertexShader = """
    attribute vec2 aPosition;
    attribute vec2 aTexCoord;
    varying vec2 vTexCoord;
    void main(){ gl_Position=vec4(aPosition,0.0,1.0); vTexCoord=aTexCoord; }
  """
  private val fragmentShader = """
    precision highp float;
    varying vec2 vTexCoord;
    uniform sampler2D uSource;
    uniform sampler2D uMask;
    uniform vec4 uGrade;
    uniform vec3 uLook;
    uniform float uInvertMask;
    void main(){
      vec4 original=texture2D(uSource,vTexCoord);
      float m=texture2D(uMask,vTexCoord).r;
      m=mix(m,1.0-m,step(0.5,uInvertMask));
      vec3 c=(original.rgb-0.5)*clamp(uGrade.y,0.0,3.0)+0.5;
      float luma=dot(c,vec3(0.2126,0.7152,0.0722));
      c=(vec3(luma)+(c-vec3(luma))*clamp(uGrade.z,0.0,3.0))*exp2(clamp(uGrade.x,-5.0,5.0));
      c.r+=uGrade.w+uLook.y; c.g+=uLook.x+uLook.y; c.b-=uGrade.w*0.85; c.b+=uLook.y;
      gl_FragColor=vec4(mix(original.rgb,clamp(c,0.0,1.0),clamp(m*uLook.z,0.0,1.0)),original.a);
    }
  """

  @ReactMethod fun getCapabilities(promise: Promise) {
    val result=Arguments.createMap()
    result.putString("platform","android"); result.putBoolean("available",true)
    result.putString("backend","opengles2"); result.putInt("maxTextureSize",4096)
    result.putString("note","GLES2 offscreen masked colour-grade pass with cached EGL context and shader program; runtime device limits apply.")
    promise.resolve(result)
  }

  @ReactMethod fun releaseResources(promise: Promise) {
    executor.execute {
      try { releaseEgl(); promise.resolve(true) }
      catch(e:Throwable) { promise.reject("GPU_MASK_RELEASE",e.message,e) }
    }
  }

  override fun onTrimMemory(level:Int) {
    if(level>=android.content.ComponentCallbacks2.TRIM_MEMORY_RUNNING_LOW) {
      executor.execute { releaseEgl() }
    }
  }
  override fun onLowMemory() { executor.execute { releaseEgl() } }
  override fun onConfigurationChanged(newConfig:android.content.res.Configuration) {}

  @ReactMethod fun applyMaskedGrade(
    rgbaBase64:String, maskBase64:String, width:Int, height:Int, maskWidth:Int, maskHeight:Int,
    exposure:Double, contrast:Double, saturation:Double, temperature:Double, tint:Double, fade:Double,
    maskStrength:Double, invertMask:Boolean, promise:Promise
  ) {
    executor.execute {
      try {
        require(width>0 && height>0 && width.toLong()*height<=16_777_216L) { "Frame dimensions are unsupported." }
        require(maskWidth>0 && maskHeight>0 && maskWidth.toLong()*maskHeight<=4_194_304L) { "Mask dimensions are unsupported." }
        val rgba=Base64.decode(rgbaBase64,Base64.DEFAULT)
        val mask=Base64.decode(maskBase64,Base64.DEFAULT)
        require(rgba.size==width*height*4 && mask.size==maskWidth*maskHeight) { "Input buffer sizes do not match dimensions." }
        val output=render(rgba,mask,width,height,maskWidth,maskHeight,
          floatArrayOf(exposure.toFloat(),contrast.toFloat(),saturation.toFloat(),temperature.toFloat()),
          floatArrayOf(tint.toFloat(),fade.toFloat(),maskStrength.toFloat().coerceIn(0f,1f)),if(invertMask)1f else 0f)
        val result=Arguments.createMap()
        result.putString("rgbaBase64",Base64.encodeToString(output,Base64.NO_WRAP))
        result.putInt("width",width);result.putInt("height",height);result.putString("backend","android-opengles2")
        promise.resolve(result)
      } catch(e:Throwable) { promise.reject("GPU_MASK_RENDER",e.message,e) }
    }
  }

  private fun compile(type:Int,source:String):Int {
    val shader=GLES20.glCreateShader(type);GLES20.glShaderSource(shader,source);GLES20.glCompileShader(shader)
    val status=IntArray(1);GLES20.glGetShaderiv(shader,GLES20.GL_COMPILE_STATUS,status,0)
    if(status[0]==0){val message=GLES20.glGetShaderInfoLog(shader);GLES20.glDeleteShader(shader);error("GLES shader compile failed: $message")}
    return shader
  }
  private fun ensureEgl(width:Int,height:Int) {
    if(eglDisplay==EGL14.EGL_NO_DISPLAY) {
      eglDisplay=EGL14.eglGetDisplay(EGL14.EGL_DEFAULT_DISPLAY)
      check(eglDisplay!=EGL14.EGL_NO_DISPLAY){"Could not get EGL display."}
      val versions=IntArray(2)
      check(EGL14.eglInitialize(eglDisplay,versions,0,versions,1)){"Could not initialize EGL."}
      val attrs=intArrayOf(EGL14.EGL_RENDERABLE_TYPE,4,EGL14.EGL_SURFACE_TYPE,EGL14.EGL_PBUFFER_BIT,
        EGL14.EGL_RED_SIZE,8,EGL14.EGL_GREEN_SIZE,8,EGL14.EGL_BLUE_SIZE,8,EGL14.EGL_ALPHA_SIZE,8,EGL14.EGL_NONE)
      val configs=arrayOfNulls<EGLConfig>(1);val count=IntArray(1)
      check(EGL14.eglChooseConfig(eglDisplay,attrs,0,configs,0,1,count,0)&&count[0]>0){"No EGL pbuffer config."}
      eglConfig=configs[0]
      eglContext=EGL14.eglCreateContext(eglDisplay,eglConfig,EGL14.EGL_NO_CONTEXT,
        intArrayOf(EGL14.EGL_CONTEXT_CLIENT_VERSION,2,EGL14.EGL_NONE),0)
      check(eglContext!=EGL14.EGL_NO_CONTEXT){"Could not create GLES context."}
    }
    if(eglSurface==EGL14.EGL_NO_SURFACE||surfaceWidth!=width||surfaceHeight!=height) {
      if(eglSurface!=EGL14.EGL_NO_SURFACE) EGL14.eglDestroySurface(eglDisplay,eglSurface)
      eglSurface=EGL14.eglCreatePbufferSurface(eglDisplay,eglConfig,
        intArrayOf(EGL14.EGL_WIDTH,width,EGL14.EGL_HEIGHT,height,EGL14.EGL_NONE),0)
      check(eglSurface!=EGL14.EGL_NO_SURFACE){"Could not create GLES pbuffer."}
      surfaceWidth=width;surfaceHeight=height
    }
    check(EGL14.eglMakeCurrent(eglDisplay,eglSurface,eglSurface,eglContext)){"Could not activate GLES context."}
    if(program==0) {
      val vs=compile(GLES20.GL_VERTEX_SHADER,vertexShader)
      val fs=compile(GLES20.GL_FRAGMENT_SHADER,fragmentShader)
      program=GLES20.glCreateProgram()
      GLES20.glAttachShader(program,vs);GLES20.glAttachShader(program,fs);GLES20.glLinkProgram(program)
      val linked=IntArray(1);GLES20.glGetProgramiv(program,GLES20.GL_LINK_STATUS,linked,0)
      GLES20.glDeleteShader(vs);GLES20.glDeleteShader(fs)
      check(linked[0]==1){"GLES link failed: ${GLES20.glGetProgramInfoLog(program)}"}
      positionAttribute=GLES20.glGetAttribLocation(program,"aPosition")
      texCoordAttribute=GLES20.glGetAttribLocation(program,"aTexCoord")
      sourceUniform=GLES20.glGetUniformLocation(program,"uSource")
      maskUniform=GLES20.glGetUniformLocation(program,"uMask")
      gradeUniform=GLES20.glGetUniformLocation(program,"uGrade")
      lookUniform=GLES20.glGetUniformLocation(program,"uLook")
      invertUniform=GLES20.glGetUniformLocation(program,"uInvertMask")
      val quad=floatArrayOf(-1f,-1f,0f,0f,1f,-1f,1f,0f,-1f,1f,0f,1f,1f,1f,1f,1f)
      vertexBuffer=ByteBuffer.allocateDirect(quad.size*4).order(ByteOrder.nativeOrder()).asFloatBuffer().put(quad).apply{position(0)}
    }
  }

  private fun releaseEgl() {
    if(eglDisplay!=EGL14.EGL_NO_DISPLAY) {
      if(eglContext!=EGL14.EGL_NO_CONTEXT&&eglSurface!=EGL14.EGL_NO_SURFACE)
        EGL14.eglMakeCurrent(eglDisplay,eglSurface,eglSurface,eglContext)
      if(pooledFramebuffer!=0) GLES20.glDeleteFramebuffers(1,intArrayOf(pooledFramebuffer),0)
      if(pooledTextures.any { it!=0 }) GLES20.glDeleteTextures(3,pooledTextures,0)
      pooledTextures.fill(0);pooledFramebuffer=0
      pooledWidth=0;pooledHeight=0;pooledMaskWidth=0;pooledMaskHeight=0
      if(program!=0) GLES20.glDeleteProgram(program)
      program=0;vertexBuffer=null
      if(eglSurface!=EGL14.EGL_NO_SURFACE) EGL14.eglDestroySurface(eglDisplay,eglSurface)
      if(eglContext!=EGL14.EGL_NO_CONTEXT) EGL14.eglDestroyContext(eglDisplay,eglContext)
      EGL14.eglTerminate(eglDisplay)
    }
    eglDisplay=EGL14.EGL_NO_DISPLAY;eglContext=EGL14.EGL_NO_CONTEXT;eglSurface=EGL14.EGL_NO_SURFACE
    eglConfig=null;surfaceWidth=0;surfaceHeight=0
  }

  private fun render(
    rgba:ByteArray,mask:ByteArray,w:Int,h:Int,mw:Int,mh:Int,grade:FloatArray,look:FloatArray,invert:Float
  ):ByteArray {
    ensureEgl(w,h)
    GLES20.glUseProgram(program)
    val quad=vertexBuffer ?: error("GLES vertex buffer is unavailable.")
    quad.position(0);GLES20.glEnableVertexAttribArray(positionAttribute)
    GLES20.glVertexAttribPointer(positionAttribute,2,GLES20.GL_FLOAT,false,16,quad)
    quad.position(2);GLES20.glEnableVertexAttribArray(texCoordAttribute)
    GLES20.glVertexAttribPointer(texCoordAttribute,2,GLES20.GL_FLOAT,false,16,quad)
    if(pooledTextures[0]==0 || pooledWidth!=w || pooledHeight!=h || pooledMaskWidth!=mw || pooledMaskHeight!=mh) {
      if(pooledFramebuffer!=0) GLES20.glDeleteFramebuffers(1,intArrayOf(pooledFramebuffer),0)
      if(pooledTextures.any { it!=0 }) GLES20.glDeleteTextures(3,pooledTextures,0)
      GLES20.glGenTextures(3,pooledTextures,0)
      val generated=IntArray(1);GLES20.glGenFramebuffers(1,generated,0);pooledFramebuffer=generated[0]
      pooledWidth=w;pooledHeight=h;pooledMaskWidth=mw;pooledMaskHeight=mh
      for(i in 0..2) {
        GLES20.glBindTexture(GLES20.GL_TEXTURE_2D,pooledTextures[i])
        GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D,GLES20.GL_TEXTURE_MIN_FILTER,GLES20.GL_LINEAR)
        GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D,GLES20.GL_TEXTURE_MAG_FILTER,GLES20.GL_LINEAR)
        GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D,GLES20.GL_TEXTURE_WRAP_S,GLES20.GL_CLAMP_TO_EDGE)
        GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D,GLES20.GL_TEXTURE_WRAP_T,GLES20.GL_CLAMP_TO_EDGE)
        val tw=if(i==1) mw else w;val th=if(i==1) mh else h
        val format=if(i==1) GLES20.GL_LUMINANCE else GLES20.GL_RGBA
        GLES20.glTexImage2D(GLES20.GL_TEXTURE_2D,0,format,tw,th,0,format,GLES20.GL_UNSIGNED_BYTE,null)
      }
      GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER,pooledFramebuffer)
      GLES20.glBindTexture(GLES20.GL_TEXTURE_2D,pooledTextures[2])
      GLES20.glFramebufferTexture2D(GLES20.GL_FRAMEBUFFER,GLES20.GL_COLOR_ATTACHMENT0,GLES20.GL_TEXTURE_2D,pooledTextures[2],0)
      check(GLES20.glCheckFramebufferStatus(GLES20.GL_FRAMEBUFFER)==GLES20.GL_FRAMEBUFFER_COMPLETE){"GLES framebuffer is incomplete."}
    }
    fun upload(unit:Int,id:Int,tw:Int,th:Int,format:Int,data:ByteArray) {
      GLES20.glActiveTexture(GLES20.GL_TEXTURE0+unit);GLES20.glBindTexture(GLES20.GL_TEXTURE_2D,id)
      val buffer=ByteBuffer.allocateDirect(data.size).put(data).apply{position(0)}
      GLES20.glTexSubImage2D(GLES20.GL_TEXTURE_2D,0,0,0,tw,th,format,GLES20.GL_UNSIGNED_BYTE,buffer)
    }
    upload(0,pooledTextures[0],w,h,GLES20.GL_RGBA,rgba)
    upload(1,pooledTextures[1],mw,mh,GLES20.GL_LUMINANCE,mask)
    GLES20.glUniform1i(sourceUniform,0);GLES20.glUniform1i(maskUniform,1)
    GLES20.glUniform4fv(gradeUniform,1,grade,0);GLES20.glUniform3fv(lookUniform,1,look,0)
    GLES20.glUniform1f(invertUniform,invert)
    GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER,pooledFramebuffer)
    GLES20.glActiveTexture(GLES20.GL_TEXTURE2);GLES20.glBindTexture(GLES20.GL_TEXTURE_2D,pooledTextures[2])
    GLES20.glViewport(0,0,w,h);GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP,0,4)
    val raw=ByteBuffer.allocateDirect(w*h*4);GLES20.glReadPixels(0,0,w,h,GLES20.GL_RGBA,GLES20.GL_UNSIGNED_BYTE,raw)
    val output=ByteArray(w*h*4);raw.position(0);raw.get(output)
    GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER,0)
    GLES20.glDisableVertexAttribArray(positionAttribute);GLES20.glDisableVertexAttribArray(texCoordAttribute)
    return output
  }

  override fun invalidate() {
    reactApplicationContext.unregisterComponentCallbacks(this)
    executor.execute { try { releaseEgl() } finally { executor.shutdown() } }
    super.invalidate()
  }
}
