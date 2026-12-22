# frozen_string_literal: true

require 'xcodeproj'

production = ENV['MOBILE_BUILD_PROFILE'] == 'production-release'
host_id = production ? 'com.mcpemails.mobile' : 'com.mcpemails.staging'
target_name = 'MCPEmailsReview'
extension_id = "#{host_id}.review"
prefix = '$(AppIdentifierPrefix)'
grant = '../modules/air-preview/ios/ApprovalGrant.swift'
folder = '../notification-extension'
entitlements = production ? "#{folder}/ProductionReview.entitlements" : "#{folder}/Review.entitlements"
sources = [grant, "#{folder}/NotificationViewController.swift", "#{folder}/NotificationService.swift"]

Dir.chdir(File.expand_path('../ios', __dir__))
(sources + [entitlements, "#{folder}/Info.plist"]).each { |f| abort "Missing #{f}" unless File.file?(f) }
abort 'Unexpected extension access group' unless Xcodeproj::Plist.read_from_path(entitlements)['keychain-access-groups'] == [prefix + extension_id]

project = Xcodeproj::Project.open('MCPEmails.xcodeproj')
host = project.targets.find { |t| t.name == 'MCPEmails' && t.symbol_type == :application }
abort 'Unexpected MCPEmails app identity' unless host && host.build_configurations.all? do |config|
  config.build_settings['PRODUCT_BUNDLE_IDENTIFIER'] == host_id &&
    config.build_settings['CODE_SIGN_ENTITLEMENTS'] == 'MCPEmails/MCPEmails.entitlements'
end

# AirPreview.podspec includes *.swift. The grant must be in this Swift module
# for the host and in the extension's Sources phase for the separate process.
if File.directory?('Pods/Pods.xcodeproj')
  pods = Xcodeproj::Project.open('Pods/Pods.xcodeproj')
  air = pods.targets.find { |t| t.name == 'AirPreview' }
  unless air&.source_build_phase&.files_references&.any? { |file| file.path.end_with?('ApprovalGrant.swift') }
    abort 'Run pod install in ios after adding ApprovalGrant.swift, then repeat this step.'
  end
end

host_plist = Xcodeproj::Plist.read_from_path('MCPEmails/Info.plist')
host_file = 'MCPEmails/MCPEmails.entitlements'
access = Xcodeproj::Plist.read_from_path(host_file)
groups = access.fetch('keychain-access-groups', [])
# Keep Expo SecureStore's default group first, never give the extension that group.
access['keychain-access-groups'] = ([prefix + host_id] + groups + [prefix + extension_id]).uniq

review = project.targets.find { |t| t.name == target_name }
if review && (review.symbol_type != :app_extension || review.build_configurations.any? { |c| c.build_settings['PRODUCT_BUNDLE_IDENTIFIER'] != extension_id })
  abort 'Conflicting MCPEmailsReview target'
end
review ||= project.new_target(:app_extension, target_name, :ios, '16.4', nil, :swift)
review.build_configurations.each do |config|
  base = host.build_configurations.find { |c| c.name == config.name }.build_settings
  config.build_settings.merge!(
    'PRODUCT_BUNDLE_IDENTIFIER' => extension_id,
    'PRODUCT_NAME' => '$(TARGET_NAME)',
    'APPLICATION_EXTENSION_API_ONLY' => 'YES',
    # The context vendor is looked up by name. Swift autolinking alone can omit it.
    'OTHER_LDFLAGS' => %w[$(inherited) -Wl,-needed_framework,UserNotificationsUI],
    'SKIP_INSTALL' => 'YES',
    'CODE_SIGN_STYLE' => 'Automatic',
    'CODE_SIGN_ENTITLEMENTS' => entitlements,
    'INFOPLIST_FILE' => "#{folder}/Info.plist",
    'GENERATE_INFOPLIST_FILE' => 'NO',
    'SWIFT_VERSION' => '5.0',
    'TARGETED_DEVICE_FAMILY' => base.fetch('TARGETED_DEVICE_FAMILY'),
    'IPHONEOS_DEPLOYMENT_TARGET' => base.fetch('IPHONEOS_DEPLOYMENT_TARGET'),
    'LD_RUNPATH_SEARCH_PATHS' => %w[$(inherited) @executable_path/Frameworks @executable_path/../../Frameworks]
  )
  { 'MARKETING_VERSION' => 'CFBundleShortVersionString', 'CURRENT_PROJECT_VERSION' => 'CFBundleVersion' }.each do |setting, key|
    value = host_plist.fetch(key)
    config.build_settings[setting] = value.start_with?('$') ? base.fetch(setting) : value
  end
  config.build_settings['DEVELOPMENT_TEAM'] = base['DEVELOPMENT_TEAM'] if base['DEVELOPMENT_TEAM']
end

group = project.main_group.find_subpath(target_name, true)
(sources + [entitlements, "#{folder}/Info.plist"]).each do |path|
  ref = group.files.find { |f| f.path == path } || group.new_file(path)
  review.source_build_phase.add_file_reference(ref, true) if sources.include?(path)
end
# Both processes read Localizable.strings from their own main bundle.
# Permission descriptions belong only to the app that requests them.
system('node', '../scripts/ios-strings.cjs', exception: true)
languages = project.main_group.find_subpath('MobileLanguages', true)
{ 'Localizable.strings' => [host, review], 'InfoPlist.strings' => [host] }.each do |name, targets|
  variant = languages.children.find { |child| child.name == name } || languages.new_variant_group(name)
  Dir.glob("MobileLanguages/*.lproj/#{name}").sort.each do |path|
    code = File.basename(File.dirname(path), '.lproj')
    project.root_object.known_regions << code unless project.root_object.known_regions.include?(code)
    ref = variant.files.find { |child| child.path == path } || variant.new_file(path)
    ref.name = code
    ref.last_known_file_type = 'text.plist.strings'
  end
  targets.each { |target| target.resources_build_phase.add_file_reference(variant, true) }
end

host.add_dependency(review) unless host.dependencies.any? { |dep| dep.target == review }
phase_name = 'Embed MCPEmails Review'
phase = host.copy_files_build_phases.find { |p| p.name == phase_name } || host.new_copy_files_build_phase(phase_name)
phase.symbol_dst_subfolder_spec = :plug_ins
phase.dst_path = ''
unless phase.files_references.include?(review.product_reference)
  phase.add_file_reference(review.product_reference).settings = { 'ATTRIBUTES' => ['RemoveHeadersOnCopy'] }
end
# Embed before the Expo dev launcher mutates the built host Info.plist.
host.build_phases.delete(phase)
host.build_phases.insert(host.build_phases.index(host.resources_build_phase) + 1, phase)
attributes = project.root_object.attributes['TargetAttributes'] ||= {}
[host, review].each do |target|
  fields = attributes[target.uuid] ||= {}
  fields['ProvisioningStyle'] = production ? 'Manual' : 'Automatic'
  if production
    profile = ENV.fetch(target == host ? 'MOBILE_HOST_PROFILE' : 'MOBILE_REVIEW_PROFILE')
    target.build_configurations.each do |config|
      next unless config.name == 'Release'
      config.build_settings.merge!(
        'DEVELOPMENT_TEAM' => ENV.fetch('MOBILE_APPLE_TEAM'),
        'CODE_SIGN_IDENTITY' => 'Apple Distribution',
        'CODE_SIGN_STYLE' => 'Manual',
        'PROVISIONING_PROFILE_SPECIFIER' => profile
      )
      config.build_settings['SWIFT_ACTIVE_COMPILATION_CONDITIONS'] = '$(inherited) MCPEMAILS_PRODUCTION' if target == review
    end
  end
  capabilities = fields['SystemCapabilities'] ||= {}
  capabilities['com.apple.Keychain'] = { 'enabled' => 1 }
end
project.save
Xcodeproj::Plist.write_to_path(access, host_file)
puts "Configured #{extension_id} in #{host_id}"
