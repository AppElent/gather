# The app's half of the iPhone widgets (APP-1256): writes the widgets' snapshot
# to the App Group and asks WidgetKit to draw again. Autolinked from `modules/`.
Pod::Spec.new do |s|
  s.name           = 'GatherHomeWidgets'
  s.version        = '1.0.0'
  s.summary        = 'Writes the Home Screen widgets snapshot to the App Group.'
  s.author         = 'AppElent'
  s.homepage       = 'https://github.com/AppElent/gather'
  s.license        = 'UNLICENSED'
  s.platforms      = { :ios => '15.1' }
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.frameworks     = 'WidgetKit'
  s.source_files   = '**/*.swift'
end
