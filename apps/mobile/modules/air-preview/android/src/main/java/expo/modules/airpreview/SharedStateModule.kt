package expo.modules.airpreview

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class SharedStateModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("SharedState")
  }
}
