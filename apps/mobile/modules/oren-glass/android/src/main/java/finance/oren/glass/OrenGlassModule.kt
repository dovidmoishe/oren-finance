package finance.oren.glass

import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class OrenGlassModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("OrenGlass")

    /** "liquid" (blur + AGSL lens, Android 13+), "blur" (Android 12) or "none" (tinted fill). */
    Constant("supportLevel") {
      when {
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU -> "liquid"
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.S -> "blur"
        else -> "none"
      }
    }

    View(GlassTargetView::class) {
      Name("GlassTargetView")
    }

    View(GlassView::class) {
      Name("GlassView")

      Prop("targetId") { view: GlassView, id: Int? -> view.setTargetId(id) }
      Prop("cornerRadius") { view: GlassView, radius: Float -> view.setCornerRadiusDp(radius) }
      Prop("blurRadius") { view: GlassView, radius: Float -> view.setBlurRadiusDp(radius) }
      Prop("refraction") { view: GlassView, amount: Float -> view.setRefractionDp(amount) }
      Prop("tintColor") { view: GlassView, color: Int -> view.setTintColor(color) }
      Prop("rimStrength") { view: GlassView, strength: Float -> view.setRimStrength(strength) }
      Prop("edgeColor") { view: GlassView, color: Int -> view.setEdgeColor(color) }
    }
  }
}
