package expo.modules.mediamanagement

import android.os.Build
import android.provider.MediaStore
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** Whether Android lets the app delete pictures without asking each time ("media management"). */
class MediaManagementModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("MediaManagement")

    Function("canManageMedia") {
      val context = appContext.reactContext
      context != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && MediaStore.canManageMedia(context)
    }
  }
}
