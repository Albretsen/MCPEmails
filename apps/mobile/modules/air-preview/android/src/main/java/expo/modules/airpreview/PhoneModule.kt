package expo.modules.airpreview

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.ContactsContract.CommonDataKinds.Email
import android.text.format.DateFormat
import expo.modules.kotlin.activityresult.AppContextActivityResultContract
import expo.modules.kotlin.activityresult.AppContextActivityResultLauncher
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

// The phone's own list of email addresses, with a line for each address a person has. The answer comes with leave to
// read that one address, so the app needs no access to contacts.
private object PickEmail : AppContextActivityResultContract<String, Uri?> {
  override fun createIntent(context: Context, input: String): Intent = Intent(Intent.ACTION_PICK).setType(input)

  override fun parseResult(input: String, resultCode: Int, intent: Intent?): Uri? =
    if (resultCode == Activity.RESULT_OK) intent?.data else null
}

class PhoneModule : Module() {
  private lateinit var emails: AppContextActivityResultLauncher<String, Uri?>
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("Phone")

    // Before Android 10 the camera also needs access to the phone's files, which the app doesn't ask for.
    Constant("camera") {
      Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q &&
        context.packageManager.hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY)
    }

    Constant("hour24") { DateFormat.is24HourFormat(context) }

    RegisterActivityContracts {
      emails = registerForActivityResult(PickEmail)
    }

    AsyncFunction("pickEmailAsync") Coroutine { ->
      val chosen = emails.launch(Email.CONTENT_TYPE)
      withContext(Dispatchers.IO) {
        chosen?.let { context.contentResolver.query(it, arrayOf(Email.ADDRESS), null, null, null) }
          ?.use { row -> if (row.moveToFirst()) row.getString(0) else null }
      }
    }
  }
}
