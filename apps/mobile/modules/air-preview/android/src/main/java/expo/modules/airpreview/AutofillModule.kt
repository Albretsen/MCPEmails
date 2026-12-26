package expo.modules.airpreview

import android.os.Build
import android.view.autofill.AutofillManager
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class AutofillModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("Autofill")
    // Android offers to save a password when its field goes away, also one that
    // was emptied first. After this there is nothing left to offer.
    Function("cancel") {
      if (Build.VERSION.SDK_INT >= 26) {
        appContext.currentActivity?.getSystemService(AutofillManager::class.java)?.cancel()
      }
    }
  }
}
