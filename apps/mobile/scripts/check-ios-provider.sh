#!/bin/bash
# Expo can finish pod installation despite a timed-out @ExpoModule scan.
# Require registration in getModuleClasses' release branch, not just an import
# or a Debug-only reference. The archive script runs this after Xcode's rescan.
set -euo pipefail
provider=${1:?Supply generated ExpoModulesProvider.swift}
if ! awk '
  /^[[:space:]]*internal import ExpoHaptics[[:space:]]*$/ { imported=1 }
  /func getModuleClasses\(\)/ { classes=1; next }
  classes && /^  }/ { classes=0 }
  classes && /#if EXPO_CONFIGURATION_DEBUG/ { debug=1; next }
  classes && /#else/ { debug=0; next }
  classes && /#endif/ { debug=0; next }
  classes && !debug && /^[[:space:]]*\(module: HapticsModule\.self,/ { registered=1 }
  END { if (!imported || !registered) exit 1 }
' "$provider"; then
  echo 'Release ExpoModulesProvider is missing ExpoHaptics. Retry the native module scan and rebuild.' >&2
  exit 1
fi
