require 'xcodeproj'
name = 'StagingUITests'
project = Xcodeproj::Project.new("#{name}.xcodeproj")
target = project.new_target(:ui_test_bundle, name, :ios, '17.0')
target.add_file_references([project.main_group.new_file(File.join(__dir__, "#{name}.swift"))])
target.build_configurations.each do |config|
  config.build_settings.merge!({
    'GENERATE_INFOPLIST_FILE' => 'YES',
    'PRODUCT_BUNDLE_IDENTIFIER' => 'com.mcpemails.staging.uxchecks',
    'SWIFT_VERSION' => '5.0',
    'TARGETED_DEVICE_FAMILY' => '1',
    'DEVELOPMENT_TEAM' => ENV.fetch('MOBILE_APPLE_TEAM')
  })
end
project.save
scheme = Xcodeproj::XCScheme.new
scheme.add_build_target(target)
scheme.add_test_target(target)
scheme.save_as(project.path, name)
