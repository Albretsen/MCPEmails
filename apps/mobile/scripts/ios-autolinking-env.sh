# Source from Bash in apps/mobile before pod install and archive.
export NODE_OPTIONS="${NODE_OPTIONS:+$NODE_OPTIONS }--require=\"$PWD/scripts/ios-autolinking.cjs\""
