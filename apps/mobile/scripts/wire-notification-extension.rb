# frozen_string_literal: true

require 'xcodeproj'

production = ENV['MOBILE_BUILD_PROFILE'] == 'production-release'
host_id = production ? 'com.mcpemails.mobile' : 'com.mcpemails.staging'
prefix = '$(AppIdentifierPrefix)'
native = '../modules/air-preview/ios'
# Each of these is a process of its own beside the app. Only Review gets the approval
# grant. The other two get what the app shares with them, and never the grant.
extensions = [
  { name: 'MCPEmailsReview', folder: '../notification-extension', access: 'review', shares: "#{native}/ApprovalGrant.swift",
    # The context vendor is looked up by name. Swift autolinking alone can omit it.
    flags: %w[$(inherited) -Wl,-needed_framework,UserNotificationsUI] },
  { name: 'MCPEmailsNotify', folder: '../notify-extension', access: 'shared', shares: "#{native}/SharedState.swift" },
  { name: 'MCPEmailsWidget', folder: '../widget-extension', access: 'shared', shares: "#{native}/SharedState.swift",
    pictures: %w[bank-day bank-night glider glider-night].map { |name| "../src/ui/#{name}.png" } }
]

Dir.chdir(File.expand_path('../ios', __dir__))
extensions.select! do |extension|
  next true if production || File.directory?(extension[:folder])
  puts "Skipped #{extension[:name]}: #{File.basename(extension[:folder])} is not here."
end
extensions.each do |extension|
  kind = extension[:name].delete_prefix('MCPEmails')
  extension[:id] = "#{host_id}.#{kind.downcase}"
  extension[:group] = "#{prefix}#{host_id}.#{extension[:access]}"
  extension[:profile] = "MOBILE_#{kind.upcase}_PROFILE"
  extension[:plist] = "#{extension[:folder]}/Info.plist"
  extension[:entitlements] = "#{extension[:folder]}/#{'Production' if production}#{kind}.entitlements"
  extension[:sources] = [extension[:shares], *Dir.glob("#{extension[:folder]}/*.swift").sort]
  extension[:files] = [*extension[:sources], *extension[:pictures], extension[:entitlements], extension[:plist]]
  extension[:files].each { |f| abort "Missing #{f}" unless File.file?(f) }
  abort "Unexpected #{extension[:name]} access group" unless Xcodeproj::Plist.read_from_path(extension[:entitlements])['keychain-access-groups'] == [extension[:group]]
  # Without the team it cannot name its keychain group, and would stay empty without a word.
  abort "Missing MCPReviewTeam in #{extension[:plist]}" unless Xcodeproj::Plist.read_from_path(extension[:plist])['MCPReviewTeam'] == '$(DEVELOPMENT_TEAM)'
end

project = Xcodeproj::Project.open('MCPEmails.xcodeproj')
host = project.targets.find { |t| t.name == 'MCPEmails' && t.symbol_type == :application }
abort 'Unexpected MCPEmails app identity' unless host && host.build_configurations.all? do |config|
  config.build_settings['PRODUCT_BUNDLE_IDENTIFIER'] == host_id &&
    config.build_settings['CODE_SIGN_ENTITLEMENTS'] == 'MCPEmails/MCPEmails.entitlements'
end

# AirPreview.podspec includes *.swift. What is shared must be in this Swift module
# for the host and in the extension's Sources phase for the separate process.
if File.directory?('Pods/Pods.xcodeproj')
  pods = Xcodeproj::Project.open('Pods/Pods.xcodeproj')
  air = pods.targets.find { |t| t.name == 'AirPreview' }
  compiled = air ? air.source_build_phase.files_references.map { |file| File.basename(file.path) } : []
  missing = extensions.map { |extension| File.basename(extension[:shares]) }.uniq - compiled
  abort "Run pod install in ios after adding #{missing.join(' and ')}, then repeat this step." unless missing.empty?
end

host_plist = Xcodeproj::Plist.read_from_path('MCPEmails/Info.plist')
host_file = 'MCPEmails/MCPEmails.entitlements'
access = Xcodeproj::Plist.read_from_path(host_file)
groups = access.fetch('keychain-access-groups', [])
# Keep Expo SecureStore's default group first, never give an extension that group.
access['keychain-access-groups'] = ([prefix + host_id] + groups + extensions.map { |extension| extension[:group] }).uniq

extensions.each do |extension|
  target = project.targets.find { |t| t.name == extension[:name] }
  if target && (target.symbol_type != :app_extension || target.build_configurations.any? { |c| c.build_settings['PRODUCT_BUNDLE_IDENTIFIER'] != extension[:id] })
    abort "Conflicting #{extension[:name]} target"
  end
  target ||= project.new_target(:app_extension, extension[:name], :ios, '16.4', nil, :swift)
  extension[:target] = target
  target.build_configurations.each do |config|
    base = host.build_configurations.find { |c| c.name == config.name }.build_settings
    config.build_settings.merge!(
      'PRODUCT_BUNDLE_IDENTIFIER' => extension[:id],
      'PRODUCT_NAME' => '$(TARGET_NAME)',
      'APPLICATION_EXTENSION_API_ONLY' => 'YES',
      'SKIP_INSTALL' => 'YES',
      'CODE_SIGN_STYLE' => 'Automatic',
      'CODE_SIGN_ENTITLEMENTS' => extension[:entitlements],
      'INFOPLIST_FILE' => extension[:plist],
      'GENERATE_INFOPLIST_FILE' => 'NO',
      'SWIFT_VERSION' => '5.0',
      'TARGETED_DEVICE_FAMILY' => base.fetch('TARGETED_DEVICE_FAMILY'),
      'IPHONEOS_DEPLOYMENT_TARGET' => base.fetch('IPHONEOS_DEPLOYMENT_TARGET'),
      'LD_RUNPATH_SEARCH_PATHS' => %w[$(inherited) @executable_path/Frameworks @executable_path/../../Frameworks]
    )
    config.build_settings['OTHER_LDFLAGS'] = extension[:flags] if extension[:flags]
    { 'MARKETING_VERSION' => 'CFBundleShortVersionString', 'CURRENT_PROJECT_VERSION' => 'CFBundleVersion' }.each do |setting, key|
      value = host_plist.fetch(key)
      config.build_settings[setting] = value.start_with?('$') ? base.fetch(setting) : value
    end
    config.build_settings['DEVELOPMENT_TEAM'] = base['DEVELOPMENT_TEAM'] if base['DEVELOPMENT_TEAM']
  end

  group = project.main_group.find_subpath(extension[:name], true)
  extension[:files].each do |path|
    ref = group.files.find { |f| f.path == path } || group.new_file(path)
    target.source_build_phase.add_file_reference(ref, true) if extension[:sources].include?(path)
    target.resources_build_phase.add_file_reference(ref, true) if extension[:pictures]&.include?(path)
  end
end
targets = extensions.map { |extension| extension[:target] }

# Every process reads Localizable.strings from its own main bundle.
# Permission descriptions belong only to the app that requests them.
system('node', '../scripts/ios-strings.cjs', exception: true)
languages = project.main_group.find_subpath('MobileLanguages', true)
{ 'Localizable.strings' => [host, *targets], 'InfoPlist.strings' => [host] }.each do |name, readers|
  variant = languages.children.find { |child| child.name == name } || languages.new_variant_group(name)
  Dir.glob("MobileLanguages/*.lproj/#{name}").sort.each do |path|
    code = File.basename(File.dirname(path), '.lproj')
    project.root_object.known_regions << code unless project.root_object.known_regions.include?(code)
    ref = variant.files.find { |child| child.path == path } || variant.new_file(path)
    ref.name = code
    ref.last_known_file_type = 'text.plist.strings'
  end
  readers.each { |target| target.resources_build_phase.add_file_reference(variant, true) }
end

phase = host.copy_files_build_phases.find { |p| p.symbol_dst_subfolder_spec == :plug_ins } || host.new_copy_files_build_phase
phase.name = 'Embed MCPEmails extensions'
phase.symbol_dst_subfolder_spec = :plug_ins
phase.dst_path = ''
targets.each do |target|
  host.add_dependency(target) unless host.dependencies.any? { |dep| dep.target == target }
  next if phase.files_references.include?(target.product_reference)
  phase.add_file_reference(target.product_reference).settings = { 'ATTRIBUTES' => ['RemoveHeadersOnCopy'] }
end
# Embed before the Expo dev launcher mutates the built host Info.plist.
host.build_phases.delete(phase)
host.build_phases.insert(host.build_phases.index(host.resources_build_phase) + 1, phase)
attributes = project.root_object.attributes['TargetAttributes'] ||= {}
[[host, 'MOBILE_HOST_PROFILE'], *extensions.map { |extension| extension.values_at(:target, :profile) }].each do |target, profile|
  fields = attributes[target.uuid] ||= {}
  fields['ProvisioningStyle'] = production ? 'Manual' : 'Automatic'
  if production
    target.build_configurations.each do |config|
      next unless config.name == 'Release'
      config.build_settings.merge!(
        'DEVELOPMENT_TEAM' => ENV.fetch('MOBILE_APPLE_TEAM'),
        'CODE_SIGN_IDENTITY' => 'Apple Distribution',
        'CODE_SIGN_STYLE' => 'Manual',
        'PROVISIONING_PROFILE_SPECIFIER' => ENV.fetch(profile)
      )
      # The app gets the same from AirPreview.podspec, where its share of the code is.
      config.build_settings['SWIFT_ACTIVE_COMPILATION_CONDITIONS'] = '$(inherited) MCPEMAILS_PRODUCTION' unless target == host
    end
  end
  capabilities = fields['SystemCapabilities'] ||= {}
  capabilities['com.apple.Keychain'] = { 'enabled' => 1 }
end
project.save
Xcodeproj::Plist.write_to_path(access, host_file)
puts "Configured #{extensions.map { |extension| extension[:id] }.join(', ')} in #{host_id}"
