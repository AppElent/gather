Pod::Spec.new do |s|
  s.name           = 'HomeWizardLocal'
  s.version        = '1.0.0'
  s.summary        = 'Finds and reads HomeWizard meters on the home network (APP-498).'
  s.description    = 'Bonjour discovery and certificate-pinned HTTPS for the HomeWizard local API v2.'
  s.author         = 'AppElent'
  s.homepage       = 'https://github.com/AppElent/gather'
  s.license        = { :type => 'UNLICENSED' }
  s.platforms      = { :ios => '16.4' }
  s.source         = { git: 'https://github.com/AppElent/gather.git' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.swift'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
