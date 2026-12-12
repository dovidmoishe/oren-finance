package finance.oren.glass

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Canvas
import android.graphics.RenderNode
import android.os.Build
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView

/**
 * Wraps the content that sits behind glass. Its children draw into [captureNode] every
 * frame they change, and every [GlassView] pointed at this target draws that same node
 * through its lens. React children are proxied into [container] so they can be recorded.
 */
@SuppressLint("ViewConstructor")
class GlassTargetView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val listeners = LinkedHashSet<GlassView>()
  internal val container = CaptureContainer(context)

  internal val captureNode: RenderNode? =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) RenderNode("OrenGlassTarget") else null

  init {
    super.addView(container, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
  }

  internal fun addGlass(glass: GlassView) {
    listeners.add(glass)
  }

  internal fun removeGlass(glass: GlassView) {
    listeners.remove(glass)
  }

  /** Something behind the glass changed: every lens re-records on its next frame. */
  internal fun notifyChanged() {
    listeners.forEach { it.invalidate() }
  }

  /**
   * Records children into [captureNode] and draws that node, so the capture costs one extra
   * display-list reference, not a second draw of the content. RenderNode records child
   * nodes by reference, so scrolling and animations keep the capture current.
   */
  inner class CaptureContainer(context: Context) : FrameLayout(context) {
    override fun dispatchDraw(canvas: Canvas) {
      val node = captureNode
      if (node == null || !canvas.isHardwareAccelerated || width == 0 || height == 0) {
        super.dispatchDraw(canvas)
        return
      }
      node.setPosition(0, 0, width, height)
      val recording = node.beginRecording(width, height)
      try {
        super.dispatchDraw(recording)
      } finally {
        node.endRecording()
      }
      canvas.drawRenderNode(node)
      notifyChanged()
    }

    // A descendant changed without re-recording this container (scroll, RenderNode animation).
    override fun onDescendantInvalidated(child: View, target: View) {
      super.onDescendantInvalidated(child, target)
      notifyChanged()
    }

    // React Native's UIManager lays children out; stop native layout passes here.
    override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) = Unit

    @SuppressLint("MissingSuperCall")
    override fun requestLayout() = Unit
  }

  // --- Proxy React children into the capture container. ---

  override fun addView(child: View?) = if (child === container) super.addView(child) else container.addView(child)

  override fun addView(child: View?, index: Int) =
    if (child === container) super.addView(child, index) else container.addView(child, index)

  override fun addView(child: View?, params: ViewGroup.LayoutParams?) =
    if (child === container) super.addView(child, params) else container.addView(child, params)

  override fun addView(child: View?, index: Int, params: ViewGroup.LayoutParams?) =
    if (child === container) super.addView(child, index, params) else container.addView(child, index, params)

  override fun addView(child: View?, width: Int, height: Int) =
    if (child === container) super.addView(child, width, height) else container.addView(child, width, height)

  override fun updateViewLayout(view: View?, params: ViewGroup.LayoutParams?) =
    if (view === container) super.updateViewLayout(view, params) else container.updateViewLayout(view, params)

  override fun removeView(view: View?) = if (view === container) super.removeView(view) else container.removeView(view)

  override fun removeViewAt(index: Int) = container.removeViewAt(index)

  override fun removeViews(start: Int, count: Int) = container.removeViews(start, count)

  override fun removeViewsInLayout(start: Int, count: Int) = container.removeViewsInLayout(start, count)

  override fun removeAllViews() = container.removeAllViews()

  override fun removeAllViewsInLayout() = container.removeAllViewsInLayout()

  override fun getChildCount(): Int = container.childCount

  override fun getChildAt(index: Int): View? = container.getChildAt(index)

  // Keep the parent/child contract intact for gesture handler and react-native-screens.
  override fun indexOfChild(child: View?): Int =
    if (child === container) super.indexOfChild(child) else container.indexOfChild(child)

  override fun startViewTransition(view: View?) =
    if (view === container) super.startViewTransition(view) else container.startViewTransition(view)

  override fun endViewTransition(view: View?) =
    if (view === container) super.endViewTransition(view) else container.endViewTransition(view)

  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
    val width = MeasureSpec.getSize(widthMeasureSpec)
    val height = MeasureSpec.getSize(heightMeasureSpec)
    setMeasuredDimension(width, height)
    container.measure(
      MeasureSpec.makeMeasureSpec(width, MeasureSpec.EXACTLY),
      MeasureSpec.makeMeasureSpec(height, MeasureSpec.EXACTLY),
    )
  }

  override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
    container.layout(0, 0, right - left, bottom - top)
  }
}
