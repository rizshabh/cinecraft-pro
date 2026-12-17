package com.cinecraftpro

import kotlin.math.abs
import kotlin.math.acos
import kotlin.math.asin
import kotlin.math.atan
import kotlin.math.atan2
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.cosh
import kotlin.math.exp
import kotlin.math.floor
import kotlin.math.hypot
import kotlin.math.ln
import kotlin.math.log10
import kotlin.math.log2
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.round
import kotlin.math.sign
import kotlin.math.sin
import kotlin.math.sinh
import kotlin.math.sqrt
import kotlin.math.tan
import kotlin.math.tanh
import kotlin.math.truncate
import kotlin.math.withSign

/**
 * DCTL (DaVinci Resolve's C-like colour transform language) → 3D LUT.
 *
 * A small interpreter for the common subset: `#define` constants, `DEFINE_UI_PARAMS` (their default values are used),
 * `__CONSTANT__` globals, `__DEVICE__` helper functions, float / float2 / float3 / int / bool, 1-D arrays, if / else,
 * for / while / do loops, ternaries, `make_float3`, `.x .y .z` and the usual `_powf`, `_logf`, `_fmaxf`… maths.
 * The `transform(p_Width, p_Height, p_X, p_Y, p_R, p_G, p_B)` entry point is run for every point of an n³ grid, which
 * turns the DCTL into a LUT. DCTLs that read textures or depend on the pixel position are rejected, because a LUT can
 * only hold colour-to-colour transforms.
 */
object Dctl {
  class DctlError(msg: String) : Exception(msg)

  @Synchronized fun bake(source: String, n: Int = 33): FloatArray {
    val prog = Parser(expand(Lexer(preprocess(source)).tokens())).program()
    val tf = prog.funcs["transform"] ?: throw DctlError("No transform() function found in this DCTL.")
    if (tf.params.size != 7 || tf.params.subList(4, 7).any { it.first != "float" })
      throw DctlError("Only colour DCTLs (transform with p_R, p_G, p_B) can become a LUT; this one reads image textures.")
    if (uses(tf.body, setOf(tf.params[2].second, tf.params[3].second)))
      throw DctlError("This DCTL changes with the pixel position, so it is not a pure colour transform.")
    val run = Interp(prog)
    val out = FloatArray(n * n * n * 3)
    for (b in 0 until n) for (g in 0 until n) for (r in 0 until n) {
      val res = run.call(tf, listOf(IVal(1920), IVal(1080), IVal(0), IVal(0),
        floatArrayOf(r / (n - 1f)), floatArrayOf(g / (n - 1f)), floatArrayOf(b / (n - 1f))))
      val v = res as? FloatArray ?: throw DctlError("transform() must return a float3.")
      if (v.size < 3) throw DctlError("transform() must return a float3.")
      val o = 3 * (r + n * (g + n * b))
      for (k in 0..2) out[o + k] = (if (v[k].isNaN()) 0f else v[k]).coerceIn(0f, 1f)
    }
    return out
  }

  // ───────────── preprocessing ─────────────

  private val macros = HashMap<String, List<Tok>>()

  /** Removes comments, collects `#define`s and turns `DEFINE_UI_PARAMS` into constants at their default value. */
  private fun preprocess(src: String): String {
    macros.clear()
    val noComments = src.replace(Regex("/\\*[\\s\\S]*?\\*/"), " ").replace(Regex("//[^\\n]*"), "")
    val out = StringBuilder()
    for (raw in noComments.replace("\\\r\n", " ").replace("\\\n", " ").lines()) {
      val line = raw.trim()
      if (line.startsWith("#")) {
        val m = Regex("^#\\s*define\\s+([A-Za-z_][A-Za-z0-9_]*)(\\(?)\\s*(.*)$").find(line)
        if (m != null) {
          if (m.groupValues[2] == "(") throw DctlError("Function-style #define macros are not supported (${m.groupValues[1]}).")
          macros[m.groupValues[1]] = Lexer(m.groupValues[3]).tokens().dropLast(1)
        }
        continue
      }
      out.append(raw).append('\n')
    }
    // DEFINE_UI_PARAMS(name, label, kind, default, ...)
    val text = out.toString()
    val sb = StringBuilder(); var i = 0
    while (true) {
      val k = text.indexOf("DEFINE_UI_PARAMS", i)
      if (k < 0) { sb.append(text, i, text.length); break }
      sb.append(text, i, k)
      val open = text.indexOf('(', k); var depth = 0; var j = open
      while (j < text.length) { if (text[j] == '(') depth++ else if (text[j] == ')') { depth--; if (depth == 0) break }; j++ }
      val args = splitTop(text.substring(open + 1, j))
      i = j + 1
      if (args.size < 4) continue
      val name = args[0].trim(); val kind = args[2].trim()
      when (kind) {
        "DCTLUI_COMBO_BOX" -> {
          val enums = args.getOrNull(4)?.trim()?.removePrefix("{")?.removeSuffix("}")?.split(',')?.map { it.trim() }?.filter { it.isNotEmpty() }.orEmpty()
          enums.forEachIndexed { idx, e -> sb.append("__CONSTANT__ int $e = $idx;\n") }
          sb.append("__CONSTANT__ int $name = ${args[3].trim()};\n")
        }
        "DCTLUI_CHECK_BOX" -> sb.append("__CONSTANT__ int $name = ${args[3].trim()};\n")
        "DCTLUI_SLIDER_INT" -> sb.append("__CONSTANT__ int $name = ${args[3].trim()};\n")
        else -> sb.append("__CONSTANT__ float $name = ${args[3].trim()};\n")
      }
    }
    return sb.toString()
  }

  private fun splitTop(s: String): List<String> {
    val parts = ArrayList<String>(); var depth = 0; var start = 0; var inStr = false
    for ((idx, ch) in s.withIndex()) {
      if (ch == '"') inStr = !inStr
      if (inStr) continue
      if (ch == '(' || ch == '{') depth++ else if (ch == ')' || ch == '}') depth--
      else if (ch == ',' && depth == 0) { parts.add(s.substring(start, idx)); start = idx + 1 }
    }
    parts.add(s.substring(start)); return parts
  }

  private fun expand(toks: List<Tok>, depth: Int = 0): List<Tok> {
    if (depth > 16) throw DctlError("#define macros nest too deeply.")
    val out = ArrayList<Tok>()
    var changed = false
    for (t in toks) {
      val m = if (t.kind == 'i') macros[t.text] else null
      if (m != null) { out.addAll(m); changed = true } else out.add(t)
    }
    return if (changed) expand(out, depth + 1) else out
  }

  // ───────────── lexer ─────────────

  /** kind: 'n' number, 'i' identifier, 's' string, 'o' operator, 'e' end. */
  class Tok(val kind: Char, val text: String, val num: Double = 0.0, val isInt: Boolean = false)

  private class Lexer(val s: String) {
    var p = 0
    fun tokens(): List<Tok> {
      val out = ArrayList<Tok>()
      while (true) {
        while (p < s.length && s[p].isWhitespace()) p++
        if (p >= s.length) { out.add(Tok('e', "")); return out }
        val c = s[p]
        when {
          c.isLetter() || c == '_' -> { val st = p; while (p < s.length && (s[p].isLetterOrDigit() || s[p] == '_')) p++; out.add(Tok('i', s.substring(st, p))) }
          c.isDigit() || (c == '.' && p + 1 < s.length && s[p + 1].isDigit()) -> out.add(number())
          c == '"' -> { val st = ++p; while (p < s.length && s[p] != '"') p++; out.add(Tok('s', s.substring(st, p))); p++ }
          else -> {
            val two = if (p + 1 < s.length) s.substring(p, p + 2) else ""
            if (two in OPS2) { out.add(Tok('o', two)); p += 2 } else { out.add(Tok('o', c.toString())); p++ }
          }
        }
      }
    }
    fun number(): Tok {
      val st = p
      if (s[p] == '0' && p + 1 < s.length && (s[p + 1] == 'x' || s[p + 1] == 'X')) {
        p += 2; while (p < s.length && s[p].isLetterOrDigit()) p++
        return Tok('n', s.substring(st, p), s.substring(st + 2, p).trimEnd('u', 'U', 'l', 'L').toLong(16).toDouble(), true)
      }
      var isInt = true
      while (p < s.length && s[p].isDigit()) p++
      if (p < s.length && s[p] == '.') { isInt = false; p++; while (p < s.length && s[p].isDigit()) p++ }
      if (p < s.length && (s[p] == 'e' || s[p] == 'E')) {
        isInt = false; p++; if (p < s.length && (s[p] == '+' || s[p] == '-')) p++
        while (p < s.length && s[p].isDigit()) p++
      }
      val txt = s.substring(st, p)
      if (p < s.length && (s[p] == 'f' || s[p] == 'F')) { isInt = false; p++ }
      while (p < s.length && (s[p] == 'u' || s[p] == 'U' || s[p] == 'l' || s[p] == 'L')) p++
      return Tok('n', txt, txt.toDouble(), isInt)
    }
    companion object { val OPS2 = setOf("<=", ">=", "==", "!=", "&&", "||", "++", "--", "+=", "-=", "*=", "/=", "%=", "->") }
  }

  // ───────────── AST ─────────────

  sealed class E {
    class Num(val v: Any) : E()
    class Var(val name: String) : E()
    class Un(val op: String, val e: E) : E()
    class Bin(val op: String, val a: E, val b: E) : E()
    class Assign(val op: String, val target: E, val value: E) : E()
    class Tern(val c: E, val a: E, val b: E) : E()
    class Call(val name: String, val args: List<E>) : E()
    class Member(val e: E, val comp: String) : E()
    class Index(val e: E, val idx: E) : E()
    class Cast(val type: String, val e: E) : E()
    class IncDec(val target: E, val delta: Int, val prefix: Boolean) : E()
    class Init(val items: List<E>) : E()
  }

  sealed class S {
    class Decl(val type: String, val vars: List<Triple<String, E?, E?>>) : S()  // name, array size, initialiser
    class Ex(val e: E) : S()
    class If(val c: E, val a: S, val b: S?) : S()
    class For(val init: S?, val cond: E?, val step: E?, val body: S) : S()
    class While(val c: E, val body: S, val doFirst: Boolean) : S()
    class Ret(val e: E?) : S()
    class Block(val list: List<S>) : S()
    object Break : S()
    object Continue : S()
  }

  class Func(val ret: String, val name: String, val params: List<Pair<String, String>>, val body: S.Block)
  class Program(val globals: List<S.Decl>, val funcs: Map<String, Func>)

  private val TYPES = setOf("float", "float2", "float3", "float4", "int", "uint", "bool", "void", "__TEXTURE__", "unsigned", "double", "char", "short", "long")
  private val QUALS = setOf("__DEVICE__", "__CONSTANT__", "__CONSTANTREF__", "const", "static", "inline", "__RESTRICT__", "__inline__", "__device__", "__constant__", "extern", "register", "signed")

  private class Parser(val t: List<Tok>) {
    var p = 0
    fun peek(o: Int = 0) = t[minOf(p + o, t.size - 1)]
    fun next() = t[p++]
    fun isOp(s: String, o: Int = 0) = peek(o).kind == 'o' && peek(o).text == s
    fun eat(s: String): Boolean { if (isOp(s)) { p++; return true }; return false }
    fun expect(s: String) { if (!eat(s)) throw DctlError("Expected '$s' near '${peek().text}'.") }
    fun ident(): String { val k = next(); if (k.kind != 'i') throw DctlError("Expected a name near '${k.text}'."); return k.text }
    fun skipQuals() { while (peek().kind == 'i' && peek().text in QUALS) p++ }
    fun isType(o: Int = 0): Boolean { var i = o; while (peek(i).kind == 'i' && peek(i).text in QUALS) i++; return peek(i).kind == 'i' && peek(i).text in TYPES }
    fun type(): String {
      skipQuals()
      var ty = ident()
      if (ty == "unsigned") { ty = if (peek().kind == 'i' && peek().text in TYPES) ident() else "int" }
      if (ty == "uint" || ty == "short" || ty == "long" || ty == "char") ty = "int"
      if (ty == "double") ty = "float"
      skipQuals()
      if (isOp("*") || isOp("&")) throw DctlError("Pointers and references are not supported in imported DCTLs.")
      return ty
    }

    fun program(): Program {
      val globals = ArrayList<S.Decl>(); val funcs = HashMap<String, Func>()
      while (peek().kind != 'e') {
        if (eat(";")) continue
        if (peek().kind == 'i' && (peek().text == "typedef" || peek().text == "struct"))
          throw DctlError("structs and typedefs are not supported in imported DCTLs.")
        val ty = type()
        val name = ident()
        if (isOp("(")) {
          next()
          val params = ArrayList<Pair<String, String>>()
          if (!isOp(")")) do {
            val pt = type(); val pn = ident()
            params.add(pt to pn)
          } while (eat(","))
          expect(")")
          if (eat(";")) continue  // prototype
          funcs[name] = Func(ty, name, params, block())
        } else {
          p--
          globals.add(declRest(ty))
        }
      }
      return Program(globals, funcs)
    }

    fun declRest(ty: String): S.Decl {
      val vars = ArrayList<Triple<String, E?, E?>>()
      do {
        val name = ident()
        var size: E? = null
        if (eat("[")) { size = if (isOp("]")) null else expr(); expect("]"); if (size == null) size = E.Num(IVal(-1)) }
        val init = if (eat("=")) (if (isOp("{")) initList() else assign()) else null
        vars.add(Triple(name, size, init))
      } while (eat(","))
      expect(";")
      return S.Decl(ty, vars)
    }

    fun initList(): E {
      expect("{")
      val items = ArrayList<E>()
      if (!isOp("}")) do { if (isOp("}")) break; items.add(if (isOp("{")) initList() else assign()) } while (eat(","))
      expect("}")
      return E.Init(items)
    }

    fun block(): S.Block {
      expect("{")
      val list = ArrayList<S>()
      while (!eat("}")) { if (peek().kind == 'e') throw DctlError("Missing '}'."); list.add(stmt()) }
      return S.Block(list)
    }

    fun stmt(): S {
      if (isOp("{")) return block()
      if (eat(";")) return S.Block(emptyList())
      val k = peek()
      if (k.kind == 'i') when (k.text) {
        "if" -> { next(); expect("("); val c = expr(); expect(")"); val a = stmt(); val b = if (peek().kind == 'i' && peek().text == "else") { next(); stmt() } else null; return S.If(c, a, b) }
        "for" -> {
          next(); expect("(")
          val init = if (eat(";")) null else if (isType()) declRest(type()) else S.Ex(expr()).also { expect(";") }
          val cond = if (isOp(";")) null else expr(); expect(";")
          val step = if (isOp(")")) null else expr(); expect(")")
          return S.For(init, cond, step, stmt())
        }
        "while" -> { next(); expect("("); val c = expr(); expect(")"); return S.While(c, stmt(), false) }
        "do" -> { next(); val body = stmt(); if (ident() != "while") throw DctlError("Expected 'while'."); expect("("); val c = expr(); expect(")"); expect(";"); return S.While(c, body, true) }
        "return" -> { next(); val e = if (isOp(";")) null else expr(); expect(";"); return S.Ret(e) }
        "break" -> { next(); expect(";"); return S.Break }
        "continue" -> { next(); expect(";"); return S.Continue }
        "switch" -> throw DctlError("switch statements are not supported in imported DCTLs.")
      }
      if (isType()) return declRest(type())
      val e = expr(); expect(";"); return S.Ex(e)
    }

    fun expr(): E { var e = assign(); while (eat(",")) e = E.Bin(",", e, assign()); return e }

    fun assign(): E {
      val lhs = ternary()
      for (op in listOf("=", "+=", "-=", "*=", "/=", "%=")) if (isOp(op)) { next(); return E.Assign(op, lhs, assign()) }
      return lhs
    }

    fun ternary(): E {
      val c = bin(0)
      if (eat("?")) { val a = assign(); expect(":"); val b = assign(); return E.Tern(c, a, b) }
      return c
    }

    val levels = listOf(listOf("||"), listOf("&&"), listOf("|"), listOf("^"), listOf("&"), listOf("==", "!="), listOf("<", ">", "<=", ">="), listOf("+", "-"), listOf("*", "/", "%"))
    fun bin(level: Int): E {
      if (level == levels.size) return unary()
      var a = bin(level + 1)
      while (true) {
        val op = levels[level].firstOrNull { isOp(it) } ?: return a
        next(); a = E.Bin(op, a, bin(level + 1))
      }
    }

    fun unary(): E {
      if (eat("-")) return E.Un("-", unary())
      if (eat("+")) return unary()
      if (eat("!")) return E.Un("!", unary())
      if (eat("~")) return E.Un("~", unary())
      if (eat("++")) return E.IncDec(unary(), 1, true)
      if (eat("--")) return E.IncDec(unary(), -1, true)
      if (isOp("(") && isType(1)) {
        next(); val ty = type(); expect(")")
        return E.Cast(ty, unary())
      }
      return postfix(primary())
    }

    fun postfix(e0: E): E {
      var e = e0
      while (true) {
        e = when {
          eat(".") -> E.Member(e, ident())
          eat("[") -> { val i = expr(); expect("]"); E.Index(e, i) }
          eat("++") -> E.IncDec(e, 1, false)
          eat("--") -> E.IncDec(e, -1, false)
          else -> return e
        }
      }
    }

    fun primary(): E {
      val k = next()
      return when (k.kind) {
        'n' -> E.Num(if (k.isInt) IVal(k.num.toInt()) else floatArrayOf(k.num.toFloat()))
        'i' -> when {
          k.text == "true" -> E.Num(IVal(1))
          k.text == "false" -> E.Num(IVal(0))
          isOp("(") -> {
            next(); val args = ArrayList<E>()
            if (!isOp(")")) do { args.add(assign()) } while (eat(","))
            expect(")"); E.Call(k.text, args)
          }
          else -> E.Var(k.text)
        }
        'o' -> if (k.text == "(") { val e = expr(); expect(")"); e } else throw DctlError("Unexpected '${k.text}'.")
        else -> throw DctlError("Unexpected end of the DCTL.")
      }
    }
  }

  private fun uses(s: S, names: Set<String>): Boolean = when (s) {
    is S.Block -> s.list.any { uses(it, names) }
    is S.Decl -> s.vars.any { (_, sz, init) -> (sz != null && usesE(sz, names)) || (init != null && usesE(init, names)) }
    is S.Ex -> usesE(s.e, names)
    is S.If -> usesE(s.c, names) || uses(s.a, names) || (s.b?.let { uses(it, names) } ?: false)
    is S.For -> (s.init?.let { uses(it, names) } ?: false) || (s.cond?.let { usesE(it, names) } ?: false) || (s.step?.let { usesE(it, names) } ?: false) || uses(s.body, names)
    is S.While -> usesE(s.c, names) || uses(s.body, names)
    is S.Ret -> s.e?.let { usesE(it, names) } ?: false
    else -> false
  }
  private fun usesE(e: E, n: Set<String>): Boolean = when (e) {
    is E.Var -> e.name in n
    is E.Un -> usesE(e.e, n)
    is E.Bin -> usesE(e.a, n) || usesE(e.b, n)
    is E.Assign -> usesE(e.target, n) || usesE(e.value, n)
    is E.Tern -> usesE(e.c, n) || usesE(e.a, n) || usesE(e.b, n)
    is E.Call -> e.args.any { usesE(it, n) }
    is E.Member -> usesE(e.e, n)
    is E.Index -> usesE(e.e, n) || usesE(e.idx, n)
    is E.Cast -> usesE(e.e, n)
    is E.IncDec -> usesE(e.target, n)
    is E.Init -> e.items.any { usesE(it, n) }
    is E.Num -> false
  }

  // ───────────── interpreter ─────────────

  /** An int value. Floats and vectors are FloatArray (size 1 = scalar), arrays are Array<Any>. */
  class IVal(val v: Int)

  private class ReturnSig(val v: Any?) : RuntimeException() { override fun fillInStackTrace() = this }
  private object BreakSig : RuntimeException() { override fun fillInStackTrace() = this }
  private object ContinueSig : RuntimeException() { override fun fillInStackTrace() = this }

  private class Interp(val prog: Program) {
    val globals = HashMap<String, Any>()
    var steps = 0L
    init {
      val scopes = arrayListOf(globals)
      for (d in prog.globals) exec(d, scopes)
    }

    fun call(f: Func, args: List<Any>): Any? {
      steps = 0
      return invoke(f, args)
    }

    private fun invoke(f: Func, args: List<Any>): Any? {
      if (args.size != f.params.size) throw DctlError("${f.name}() expects ${f.params.size} arguments.")
      val local = HashMap<String, Any>()
      f.params.forEachIndexed { i, (ty, name) -> local[name] = convert(ty, copy(args[i])) }
      val scopes = arrayListOf(globals, local)
      return try { exec(f.body, scopes); null } catch (r: ReturnSig) { r.v?.let { convert(f.ret, it) } }
    }

    fun tick() { if (++steps > 2_000_000) throw DctlError("This DCTL runs too long (endless loop?).") }

    fun lookup(name: String, scopes: List<HashMap<String, Any>>): HashMap<String, Any>? {
      for (i in scopes.indices.reversed()) if (scopes[i].containsKey(name)) return scopes[i]
      return null
    }

    fun exec(s: S, scopes: ArrayList<HashMap<String, Any>>) {
      tick()
      when (s) {
        is S.Block -> { scopes.add(HashMap()); try { for (x in s.list) exec(x, scopes) } finally { scopes.removeAt(scopes.size - 1) } }
        is S.Decl -> for ((name, size, init) in s.vars) {
          val v: Any = if (size != null) {
            val items = (init as? E.Init)?.items
            val n = toInt(eval(size, scopes)).let { if (it < 0) items?.size ?: 0 else it }
            Array<Any>(n) { i -> items?.getOrNull(i)?.let { convert(s.type, copy(eval(it, scopes))) } ?: zero(s.type) }
          } else if (init is E.Init) {
            convert(s.type, FloatArray(init.items.size) { i -> toFloat(eval(init.items[i], scopes)) })
          } else init?.let { convert(s.type, copy(eval(it, scopes))) } ?: zero(s.type)
          scopes.last()[name] = v
        }
        is S.Ex -> eval(s.e, scopes)
        is S.If -> if (truthy(eval(s.c, scopes))) exec(s.a, scopes) else s.b?.let { exec(it, scopes) }
        is S.For -> {
          scopes.add(HashMap())
          try {
            s.init?.let { exec(it, scopes) }
            while (s.cond == null || truthy(eval(s.cond, scopes))) {
              tick()
              try { exec(s.body, scopes) } catch (_: BreakSig) { break } catch (_: ContinueSig) {}
              s.step?.let { eval(it, scopes) }
            }
          } finally { scopes.removeAt(scopes.size - 1) }
        }
        is S.While -> {
          var first = s.doFirst
          while (first || truthy(eval(s.c, scopes))) {
            first = false; tick()
            try { exec(s.body, scopes) } catch (_: BreakSig) { break } catch (_: ContinueSig) {}
          }
        }
        is S.Ret -> throw ReturnSig(s.e?.let { copy(eval(it, scopes)) })
        S.Break -> throw BreakSig
        S.Continue -> throw ContinueSig
      }
    }

    fun zero(ty: String): Any = when (ty) {
      "int", "bool" -> IVal(0)
      "float2" -> FloatArray(2); "float3" -> FloatArray(3); "float4" -> FloatArray(4)
      else -> floatArrayOf(0f)
    }

    fun convert(ty: String, v: Any): Any = when (ty) {
      "int", "bool" -> if (v is IVal) v else IVal(if (ty == "bool") (if (truthy(v)) 1 else 0) else toFloat(v).toInt())
      "float" -> if (v is FloatArray && v.size == 1) v else floatArrayOf(toFloat(v))
      "float2", "float3", "float4" -> {
        val n = ty.last() - '0'
        when (v) {
          is FloatArray -> if (v.size == n) v else FloatArray(n) { v[minOf(it, v.size - 1)] }
          is IVal -> FloatArray(n) { v.v.toFloat() }
          else -> throw DctlError("Cannot use an array as $ty.")
        }
      }
      else -> v
    }

    fun copy(v: Any): Any = when (v) { is FloatArray -> v.copyOf(); is Array<*> -> Array(v.size) { copy(v[it]!!) }; else -> v }
    fun toFloat(v: Any): Float = when (v) {
      is IVal -> v.v.toFloat()
      is FloatArray -> v[0]
      else -> throw DctlError("Expected a number.")
    }
    fun toInt(v: Any): Int = if (v is IVal) v.v else toFloat(v).toInt()
    fun truthy(v: Any) = if (v is IVal) v.v != 0 else toFloat(v) != 0f

    fun eval(e: E, scopes: ArrayList<HashMap<String, Any>>): Any {
      return when (e) {
        is E.Num -> e.v
        is E.Var -> lookup(e.name, scopes)?.get(e.name) ?: throw DctlError("Unknown name '${e.name}'.")
        is E.Un -> {
          val v = eval(e.e, scopes)
          when (e.op) {
            "-" -> if (v is IVal) IVal(-v.v) else (v as FloatArray).let { a -> FloatArray(a.size) { -a[it] } }
            "!" -> IVal(if (truthy(v)) 0 else 1)
            else -> IVal(toInt(v).inv())
          }
        }
        is E.Bin -> when (e.op) {
          "&&" -> IVal(if (truthy(eval(e.a, scopes)) && truthy(eval(e.b, scopes))) 1 else 0)
          "||" -> IVal(if (truthy(eval(e.a, scopes)) || truthy(eval(e.b, scopes))) 1 else 0)
          "," -> { eval(e.a, scopes); eval(e.b, scopes) }
          else -> arith(e.op, eval(e.a, scopes), eval(e.b, scopes))
        }
        is E.Assign -> {
          val rhs = eval(e.value, scopes)
          val v = if (e.op == "=") copy(rhs) else arith(e.op.dropLast(1), eval(e.target, scopes), rhs)
          store(e.target, v, scopes)
        }
        is E.Tern -> if (truthy(eval(e.c, scopes))) eval(e.a, scopes) else eval(e.b, scopes)
        is E.Call -> call(e.name, e.args.map { eval(it, scopes) })
        is E.Member -> {
          val v = eval(e.e, scopes) as? FloatArray ?: throw DctlError("'.${e.comp}' needs a vector.")
          if (e.comp.length == 1) floatArrayOf(v[comp(e.comp[0], v.size)]) else FloatArray(e.comp.length) { v[comp(e.comp[it], v.size)] }
        }
        is E.Index -> {
          val a = eval(e.e, scopes); val i = toInt(eval(e.idx, scopes))
          when (a) {
            is Array<*> -> a.getOrNull(i) ?: throw DctlError("Array index $i is out of range.")
            is FloatArray -> floatArrayOf(a.getOrNull(i) ?: throw DctlError("Index $i is out of range."))
            else -> throw DctlError("Only arrays can be indexed.")
          }
        }
        is E.Cast -> convert(e.type, eval(e.e, scopes))
        is E.IncDec -> {
          val old = eval(e.target, scopes)
          val nv = arith("+", old, IVal(e.delta))
          store(e.target, if (old is IVal) IVal(toInt(nv)) else nv, scopes)
          if (e.prefix) nv else old
        }
        is E.Init -> FloatArray(e.items.size) { toFloat(eval(e.items[it], scopes)) }
      }
    }

    fun comp(c: Char, size: Int): Int {
      val i = when (c) { 'x', 'r' -> 0; 'y', 'g' -> 1; 'z', 'b' -> 2; 'w', 'a' -> 3; else -> throw DctlError("Unknown component '.$c'.") }
      if (i >= size) throw DctlError("Component '.$c' does not exist here.")
      return i
    }

    /** Assigns v to a variable, vector component or array element, keeping the target's type. */
    fun store(target: E, v: Any, scopes: ArrayList<HashMap<String, Any>>): Any {
      when (target) {
        is E.Var -> {
          val scope = lookup(target.name, scopes) ?: throw DctlError("Unknown name '${target.name}'.")
          val old = scope[target.name]!!
          val nv = when (old) {
            is IVal -> convert("int", v)
            is FloatArray -> convert(if (old.size == 1) "float" else "float${old.size}", v)
            else -> v
          }
          scope[target.name] = nv; return nv
        }
        is E.Member -> {
          val vec = eval(target.e, scopes) as? FloatArray ?: throw DctlError("'.${target.comp}' needs a vector.")
          val src = v as? FloatArray ?: floatArrayOf(toFloat(v))
          target.comp.forEachIndexed { k, ch -> vec[comp(ch, vec.size)] = src[minOf(k, src.size - 1)] }
          return v
        }
        is E.Index -> {
          val a = eval(target.e, scopes); val i = toInt(eval(target.idx, scopes))
          when (a) {
            is Array<*> -> {
              @Suppress("UNCHECKED_CAST") val arr = a as Array<Any>
              if (i !in arr.indices) throw DctlError("Array index $i is out of range.")
              val old = arr[i]
              arr[i] = when (old) { is IVal -> convert("int", v); is FloatArray -> convert(if (old.size == 1) "float" else "float${old.size}", v); else -> v }
            }
            is FloatArray -> { if (i !in a.indices) throw DctlError("Index $i is out of range."); a[i] = toFloat(v) }
            else -> throw DctlError("Only arrays can be indexed.")
          }
          return v
        }
        else -> throw DctlError("Cannot assign to this expression.")
      }
    }

    fun arith(op: String, a: Any, b: Any): Any {
      if (a is IVal && b is IVal) {
        val x = a.v; val y = b.v
        return IVal(when (op) {
          "+" -> x + y; "-" -> x - y; "*" -> x * y
          "/" -> if (y == 0) throw DctlError("Integer division by zero.") else x / y
          "%" -> if (y == 0) throw DctlError("Integer division by zero.") else x % y
          "<" -> if (x < y) 1 else 0; ">" -> if (x > y) 1 else 0; "<=" -> if (x <= y) 1 else 0; ">=" -> if (x >= y) 1 else 0
          "==" -> if (x == y) 1 else 0; "!=" -> if (x != y) 1 else 0
          "&" -> x and y; "|" -> x or y; "^" -> x xor y
          else -> throw DctlError("Unsupported operator '$op'.")
        })
      }
      val fa = a as? FloatArray ?: floatArrayOf(toFloat(a)); val fb = b as? FloatArray ?: floatArrayOf(toFloat(b))
      when (op) {
        "<", ">", "<=", ">=", "==", "!=" -> {
          val x = fa[0]; val y = fb[0]
          return IVal(when (op) { "<" -> x < y; ">" -> x > y; "<=" -> x <= y; ">=" -> x >= y; "==" -> x == y; else -> x != y }.let { if (it) 1 else 0 })
        }
      }
      val n = maxOf(fa.size, fb.size)
      if (fa.size != 1 && fb.size != 1 && fa.size != fb.size) throw DctlError("Vector sizes do not match.")
      return FloatArray(n) { i ->
        val x = fa[if (fa.size == 1) 0 else i]; val y = fb[if (fb.size == 1) 0 else i]
        when (op) { "+" -> x + y; "-" -> x - y; "*" -> x * y; "/" -> x / y; "%" -> x % y; else -> throw DctlError("Unsupported operator '$op'.") }
      }
    }

    fun call(name: String, args: List<Any>): Any {
      prog.funcs[name]?.let { return invoke(it, args) ?: IVal(0) }
      return builtin(name, args)
    }

    fun f(v: Any) = v as? FloatArray ?: floatArrayOf(toFloat(v))
    fun map1(a: Any, fn: (Float) -> Float): Any { val x = f(a); return FloatArray(x.size) { fn(x[it]) } }
    fun map2(a: Any, b: Any, fn: (Float, Float) -> Float): Any {
      val x = f(a); val y = f(b); val n = maxOf(x.size, y.size)
      return FloatArray(n) { fn(x[if (x.size == 1) 0 else it], y[if (y.size == 1) 0 else it]) }
    }

    fun builtin(raw: String, a: List<Any>): Any {
      val base = raw.trimStart('_')
      val name = when {
        base in B1 || base in B2 || base in B3 || base in BOTHER -> base
        base.endsWith("f") && base.dropLast(1).let { it in B1 || it in B2 || it in B3 || it in BOTHER } -> base.dropLast(1)
        else -> throw DctlError("Unknown function '$raw'.")
      }
      fun need(k: Int) { if (a.size != k) throw DctlError("$raw() expects $k arguments.") }
      return when (name) {
        "make_float2", "make_float3", "make_float4" -> {
          val n = name.last() - '0'
          val flat = a.flatMap { v -> f(v).toList() }
          if (flat.size == 1) FloatArray(n) { flat[0] } else if (flat.size != n) throw DctlError("$raw() expects $n values.") else flat.toFloatArray()
        }
        "make_int2", "make_int3" -> throw DctlError("Integer vectors are not supported.")
        in B1 -> { need(1); val fn = B1[name]!!; map1(a[0], fn) }
        in B2 -> { need(2); val fn = B2[name]!!; map2(a[0], a[1], fn) }
        "clamp" -> { need(3); map2(map2(a[0], a[1]) { x, lo -> max(x, lo) }, a[2]) { x, hi -> min(x, hi) } }
        "mix", "lerp" -> { need(3); val x = f(a[0]); val y = f(a[1]); val t = f(a[2]); val n = maxOf(x.size, y.size, t.size)
          FloatArray(n) { i -> val xi = x[if (x.size == 1) 0 else i]; xi + (y[if (y.size == 1) 0 else i] - xi) * t[if (t.size == 1) 0 else i] } }
        "fma" -> { need(3); map2(map2(a[0], a[1]) { x, y -> x * y }, a[2]) { x, y -> x + y } }
        "dot" -> { need(2); val x = f(a[0]); val y = f(a[1]); floatArrayOf(x.indices.sumOf { (x[it] * y[minOf(it, y.size - 1)]).toDouble() }.toFloat()) }
        "length" -> { need(1); val x = f(a[0]); floatArrayOf(sqrt(x.sumOf { (it * it).toDouble() }).toFloat()) }
        "normalize" -> { need(1); val x = f(a[0]); val l = sqrt(x.sumOf { (it * it).toDouble() }).toFloat(); FloatArray(x.size) { if (l > 0f) x[it] / l else 0f } }
        "cross" -> { need(2); val x = f(a[0]); val y = f(a[1]); floatArrayOf(x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]) }
        "isnan" -> IVal(if (toFloat(a[0]).isNaN()) 1 else 0)
        "isinf" -> IVal(if (toFloat(a[0]).isInfinite()) 1 else 0)
        "isfinite" -> IVal(if (toFloat(a[0]).isFinite()) 1 else 0)
        "abs" -> { need(1); val v = a[0]; if (v is IVal) IVal(kotlin.math.abs(v.v)) else map1(v) { kotlin.math.abs(it) } }
        "printf" -> IVal(0)
        else -> throw DctlError("Unknown function '$raw'.")
      }
    }

    companion object {
      val B1: Map<String, (Float) -> Float> = mapOf(
        "fabs" to { x -> abs(x) }, "sqrt" to { x -> sqrt(x) }, "rsqrt" to { x -> 1f / sqrt(x) }, "cbrt" to { x -> Math.cbrt(x.toDouble()).toFloat() },
        "exp" to { x -> exp(x) }, "exp2" to { x -> 2f.pow(x) }, "exp10" to { x -> 10f.pow(x) },
        "log" to { x -> ln(x) }, "log2" to { x -> log2(x) }, "log10" to { x -> log10(x) },
        "sin" to { x -> sin(x) }, "cos" to { x -> cos(x) }, "tan" to { x -> tan(x) },
        "asin" to { x -> asin(x) }, "acos" to { x -> acos(x) }, "atan" to { x -> atan(x) },
        "sinh" to { x -> sinh(x) }, "cosh" to { x -> cosh(x) }, "tanh" to { x -> tanh(x) },
        "floor" to { x -> floor(x) }, "ceil" to { x -> ceil(x) }, "round" to { x -> round(x) }, "trunc" to { x -> truncate(x) },
        "saturate" to { x -> x.coerceIn(0f, 1f) }, "sign" to { x -> sign(x) }, "frac" to { x -> x - floor(x) },
      )
      val B2: Map<String, (Float, Float) -> Float> = mapOf(
        "pow" to { x, y -> x.pow(y) }, "fmax" to { x, y -> max(x, y) }, "fmin" to { x, y -> min(x, y) },
        "max" to { x, y -> max(x, y) }, "min" to { x, y -> min(x, y) },
        "fmod" to { x, y -> x % y }, "atan2" to { x, y -> atan2(x, y) }, "hypot" to { x, y -> hypot(x, y) },
        "copysign" to { x, y -> x.withSign(y) }, "fdivide" to { x, y -> x / y }, "fmul" to { x, y -> x * y },
        "fdim" to { x, y -> max(x - y, 0f) }, "step" to { e, x -> if (x < e) 0f else 1f },
      )
      val B3 = setOf("clamp", "mix", "lerp", "fma")
      val BOTHER = setOf("make_float2", "make_float3", "make_float4", "make_int2", "make_int3", "dot", "length", "normalize", "cross",
        "isnan", "isinf", "isfinite", "abs", "printf")
    }
  }
}
