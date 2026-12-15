package finance.oren.glass

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Outline
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.graphics.RenderEffect
import android.graphics.RenderNode
import android.graphics.RuntimeShader
import android.graphics.Shader
import android.os.Build
import android.view.View
import android.view.ViewOutlineProvider
import android.view.ViewTreeObserver
import androidx.annotation.RequiresApi
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView
import kotlin.math.ceil

/**
 * A pane of liquid glass. Draws the linked [GlassTargetView]'s backdrop through blur and
 * the [LENS_SHADER], then its own React children on top.
 *
 * Android 13+: blur + lens. Android 12: blur, tint and a rim stroke. Older, or with no
 * target yet: tinted fill only.
 */
@SuppressLint("ViewConstructor")
class GlassView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val density = resources.displayMetrics.density

  private var targetId: Int? = null
  private var target: GlassTargetView? = null

  private var cornerRadiusPx = 24f * density
  private var blurRadiusPx = 14f * density
  private var refractionPx = 10f * density
  private var tintColor = Color.argb(150, 255, 255, 255)
  private var rimStrength = 0.35f
  private var edgeColor = Color.argb(20, 0, 0, 0)

  private val node: RenderNode? =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) RenderNode("OrenGlass") else null
  private var lens: Any? = null
  private var effectKey: String? = null

  private val path = Path()
  private val rect = RectF()
  private val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG)
  private val rimPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }
  private val edgePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }

  private val windowLocation = IntArray(2)
  private val targetLocation = IntArray(2)
  private var lastOffsetX = Int.MIN_VALUE
  private var lastOffsetY = Int.MIN_VALUE

  /** Glass moves with the keyboard and with transforms: re-record when its offset changes. */
  private val preDraw = ViewTreeObserver.OnPreDrawListener {
    val (x, y) = offsetToTarget()
    if (x != lastOffsetX || y != lastOffsetY) invalidate()
    true
  }

  init {
    setWillNotDraw(false)
    // A rounded outline lets React Native's `elevation` cast a soft shadow under the pane.
    outlineProvider = object : ViewOutlineProvider() {
      override fun getOutline(view: View, outline: Outline) {
        outline.setRoundRect(0, 0, view.width, view.height, cornerRadiusPx.coerceAtMost(minOf(view.width, view.height) / 2f))
      }
    }
  }

  fun setTargetId(id: Int?) {
    if (id == targetId) return
    targetId = id
    target?.removeGlass(this)
    target = id?.let { appContext.findView<GlassTargetView>(it) }
    if (isAttachedToWindow) target?.addGlass(this)
    invalidate()
  }

  fun setCornerRadiusDp(value: Float) = update { cornerRadiusPx = value * density }

  fun setBlurRadiusDp(value: Float) = update { blurRadiusPx = value * density }

  fun setRefractionDp(value: Float) = update { refractionPx = value * density }

  fun setTintColor(value: Int) = update { tintColor = value }

  fun setRimStrength(value: Float) = update { rimStrength = value }

  fun setEdgeColor(value: Int) = update { edgeColor = value }

  private inline fun update(change: () -> Unit) {
    change()
    effectKey = null
    invalidateOutline()
    invalidate()
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    viewTreeObserver.addOnPreDrawListener(preDraw)
    target?.addGlass(this)
  }

  override fun onDetachedFromWindow() {
    viewTreeObserver.removeOnPreDrawListener(preDraw)
    target?.removeGlass(this)
    super.onDetachedFromWindow()
  }

  override fun dispatchDraw(canvas: Canvas) {
    drawGlass(canvas)
    drawEdge(canvas)
    super.dispatchDraw(canvas)
  }

  /** Hairline that separates the pane from a same-colored background. */
  private fun drawEdge(canvas: Canvas) {
    if (width == 0 || height == 0 || Color.alpha(edgeColor) == 0) return
    val inset = density / 2f
    edgePaint.strokeWidth = density
    edgePaint.color = edgeColor
    rect.set(inset, inset, width - inset, height - inset)
    val r = (cornerRadiusPx - inset).coerceAtMost(minOf(width, height) / 2f)
    canvas.drawRoundRect(rect, r, r, edgePaint)
  }

  // ExpoView is a LinearLayout: an Android layout pass (e.g. a TextInput growing) would
  // re-stack React children in a row. React Native already positioned them; keep its frames.
  override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) = Unit

  private fun drawGlass(canvas: Canvas) {
    if (width == 0 || height == 0) return
    rect.set(0f, 0f, width.toFloat(), height.toFloat())
    path.reset()
    path.addRoundRect(rect, cornerRadiusPx, cornerRadiusPx, Path.Direction.CW)

    val source = target?.captureNode
    val glassNode = node
    if (source == null || glassNode == null || !canvas.isHardwareAccelerated || Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
      drawFallback(canvas, opaque = true)
      return
    }

    // Record a padded window of the backdrop so the lens can pull in pixels from past the rim.
    val pad = ceil(refractionPx + blurRadiusPx * 2).toInt()
    val (offsetX, offsetY) = offsetToTarget()
    lastOffsetX = offsetX
    lastOffsetY = offsetY
    val nodeWidth = width + pad * 2
    val nodeHeight = height + pad * 2

    glassNode.setPosition(0, 0, nodeWidth, nodeHeight)
    val recording = glassNode.beginRecording(nodeWidth, nodeHeight)
    try {
      recording.translate((pad - offsetX).toFloat(), (pad - offsetY).toFloat())
      recording.drawRenderNode(source)
    } finally {
      glassNode.endRecording()
    }

    val key = "$width:$height:$pad:$cornerRadiusPx:$blurRadiusPx:$refractionPx:$tintColor:$rimStrength"
    if (key != effectKey) {
      glassNode.setRenderEffect(buildEffect(pad))
      effectKey = key
    }

    canvas.save()
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
      // No shader mask on Android 12: clip to the shape, then tint and stroke on top.
      canvas.clipPath(path)
    }
    canvas.translate(-pad.toFloat(), -pad.toFloat())
    canvas.drawRenderNode(glassNode)
    canvas.restore()

    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) drawFallback(canvas, opaque = false)
  }

  private fun buildEffect(pad: Int): RenderEffect {
    val blur = RenderEffect.createBlurEffect(blurRadiusPx, blurRadiusPx, Shader.TileMode.CLAMP)
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return blur
    return RenderEffect.createChainEffect(lensEffect(pad), blur)
  }

  @RequiresApi(Build.VERSION_CODES.TIRAMISU)
  private fun lensEffect(pad: Int): RenderEffect {
    // Compile the shader once per view; only uniforms change afterwards.
    val shader = (lens as? RuntimeShader) ?: RuntimeShader(LENS_SHADER).also { lens = it }
    shader.setFloatUniform("size", width.toFloat(), height.toFloat())
    shader.setFloatUniform("origin", pad.toFloat(), pad.toFloat())
    shader.setFloatUniform("radius", cornerRadiusPx.coerceAtMost(minOf(width, height) / 2f))
    shader.setFloatUniform("refraction", refractionPx)
    shader.setFloatUniform("edge", (refractionPx * 2.4f).coerceAtLeast(8f * density))
    shader.setFloatUniform(
      "tint",
      Color.red(tintColor) / 255f,
      Color.green(tintColor) / 255f,
      Color.blue(tintColor) / 255f,
      Color.alpha(tintColor) / 255f,
    )
    shader.setFloatUniform("rim", rimStrength)
    return RenderEffect.createRuntimeShaderEffect(shader, "content")
  }

  /** Tint and rim drawn with plain paint: the whole look below Android 12, an overlay on 12. */
  private fun drawFallback(canvas: Canvas, opaque: Boolean) {
    val alpha = Color.alpha(tintColor)
    fillPaint.color = if (opaque) Color.argb(maxOf(alpha, 235), Color.red(tintColor), Color.green(tintColor), Color.blue(tintColor)) else tintColor
    canvas.drawPath(path, fillPaint)
    rimPaint.strokeWidth = density
    rimPaint.color = Color.argb((rimStrength * 255).toInt().coerceIn(0, 255), 255, 255, 255)
    canvas.drawPath(path, rimPaint)
  }

  private fun offsetToTarget(): Pair<Int, Int> {
    val t = target ?: return 0 to 0
    getLocationInWindow(windowLocation)
    t.getLocationInWindow(targetLocation)
    return (windowLocation[0] - targetLocation[0]) to (windowLocation[1] - targetLocation[1])
  }
}
