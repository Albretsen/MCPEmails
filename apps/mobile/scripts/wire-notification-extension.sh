#!/bin/bash
# Run from the staging checkout after Expo prebuild and pod install.
# The extension is pure Swift. It must not inherit the Expo Pods xcconfig.
set -euo pipefail
cd "$(dirname "$0")/.."
if ruby -rxcodeproj -rcfpropertylist -e '' 2>/dev/null; then
  exec ruby scripts/wire-notification-extension.rb
fi
# Homebrew CocoaPods bundles xcodeproj in a private gem home.
prefix=$(brew --prefix)
export GEM_HOME="$prefix/opt/cocoapods/libexec"
exec "$prefix/opt/ruby/bin/ruby" scripts/wire-notification-extension.rb
