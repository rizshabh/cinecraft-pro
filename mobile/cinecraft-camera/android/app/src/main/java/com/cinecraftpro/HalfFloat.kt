package com.cinecraftpro

/** IEEE 754 half-precision conversion (round to nearest even), for uploading float LUTs as GL_HALF_FLOAT. */
object HalfFloat {
  fun of(v: Float): Short {
    val b = java.lang.Float.floatToIntBits(v)
    val sign = (b ushr 16) and 0x8000
    val e = ((b ushr 23) and 0xff) - 127 + 15
    var m = b and 0x7fffff
    if (((b ushr 23) and 0xff) == 0xff) return (sign or 0x7c00 or (if (m != 0) 0x200 else 0)).toShort()  // inf / NaN
    if (e >= 31) return (sign or 0x7c00).toShort()                                                         // overflow → inf
    if (e <= 0) {                                                                                          // subnormal / zero
      if (e < -10) return sign.toShort()
      m = m or 0x800000
      val shift = 14 - e
      var r = m ushr shift
      val rem = m and ((1 shl shift) - 1); val halfway = 1 shl (shift - 1)
      if (rem > halfway || (rem == halfway && (r and 1) == 1)) r++
      return (sign or r).toShort()
    }
    var r = (e shl 10) or (m ushr 13)
    val rem = m and 0x1fff
    if (rem > 0x1000 || (rem == 0x1000 && (r and 1) == 1)) r++  // may carry into the exponent: still correct
    return (sign or r).toShort()
  }
}
