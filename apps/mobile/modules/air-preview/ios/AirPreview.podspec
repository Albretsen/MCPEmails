Pod::Spec.new do |s|
  s.name = 'AirPreview'
  s.version = '1.0.0'
  s.summary = 'Preview local email attachments with Quick Look'
  s.author = 'MCPEmails'
  s.license = 'AGPL-3.0'
  s.homepage = 'https://github.com/Albretsen/MCPEmails'
  s.source = { git: 'https://github.com/Albretsen/MCPEmails.git' }
  s.platforms = { ios: '16.4' }
  s.swift_version = '5.9'
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.frameworks = 'QuickLook', 'SafariServices'
  s.source_files = '*.swift'
  config = { 'DEFINES_MODULE' => 'YES' }
  if ENV['MOBILE_BUILD_PROFILE'] == 'production-release'
    config['SWIFT_ACTIVE_COMPILATION_CONDITIONS'] = '$(inherited) MCPEMAILS_PRODUCTION'
  end
  s.pod_target_xcconfig = config
end
