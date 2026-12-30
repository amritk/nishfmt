# Prints what Ruby on Windows answers for the path calls RuboCop makes.
require 'pathname'
require 'tmpdir'
require 'fileutils'
require 'open3'
def t(label)
  v = begin yield.inspect rescue "#{$!.class}: #{$!.message}" end
  puts "#{label} => #{v}"
end
puts RUBY_DESCRIPTION
t('ALT_SEPARATOR') { File::ALT_SEPARATOR }
t('SYSCASE') { File::FNM_SYSCASE }
t('external') { [Encoding.default_external, Encoding.default_internal, Encoding.find('filesystem')] }
t('Dir.tmpdir') { Dir.tmpdir }
t('ENV TEMP') { [ENV['TEMP'], ENV['TMP'], ENV['HOME'], ENV['USERPROFILE']] }
base = File.expand_path('probe-tmp', ENV.fetch('GITHUB_WORKSPACE', Dir.pwd))
FileUtils.rm_rf(base)
FileUtils.mkdir_p("#{base}/Proj/Lib/.hid")
FileUtils.mkdir_p("#{base}/a_very_long_directory_name")
%w[Proj/a.rb Proj/Lib/Foo.rb Proj/Lib/a_long_file_name.rb Proj/B.RB Proj/Lib/.hid/x.rb Proj/x.gemspec Proj/Y.GEMSPEC Proj/Fo+o.rb].each { |f| File.write("#{base}/#{f}", "x\n") }
Dir.chdir("#{base}/Proj")
puts "pwd=#{Dir.pwd}"
paths = ['a', 'A.RB', 'a.rb', './a.rb', '.\\a.rb', 'b.rb', 'B.rb', 'lib', 'LIB', 'lib/foo.rb', 'LIB\\FOO.RB', 'lib/A_LONG_FILE_NAME.RB', 'lib\\foo.rb', 'c:/x', 'C:x', 'C:', 'C:/', 'C:\\', 'c:\\X\\y', '/', '/x', '\\x', '//srv/share/a/b', '//srv/share', '//srv/share/', '//srv', '\\\\srv\\share\\a', '//srv/share/../x', 'a/../b', '..', '../..', '../../../../../../../../x', 'a.', 'a..', 'a/b.', 'b./c', 'a ', 'a /b', '**/*', '**/*.rb', '*.{rb,rbi}', 'x/', 'x//y', 'a/./b', 'x?y', 'x[a-z]y', 'x"y', 'C:/x//y/', 'C:/x/C:/y', "#{base}/Proj/C:/y", 'foo~1.rb', 'nul', 'con/x', 'a:b', 'vendor/**/*', 'lib\\**\\*', '*.', '.*', '.', '', '~x', 'Q:/x', 'D:', 'D:x', '//?/C:/x', '\\\\?\\C:\\x', "caf\u00e9/x", 'node_modules/**/*', 'x/...', '...', 'lib/.', 'lib/..', 'lib/ .rb', '**/', '**']
paths.each { |p| t("expand #{p.inspect}") { File.expand_path(p) } }
t('expand with base') { [File.expand_path('../shared/b.yml', "#{base}/Proj"), File.expand_path('..\\shared\\b.yml', "#{base}/Proj"), File.expand_path('/x.yml', "#{base}/Proj"), File.expand_path('\\x.yml', "#{base}/Proj"), File.expand_path('D:/x.yml', "#{base}/Proj"), File.expand_path('D:x.yml', "#{base}/Proj"), File.expand_path('LIB', "#{base}/proj")] }
%w[C:/a/b C:/a C:/ C: / /a //srv/share/a/b //srv/share/a //srv/share //srv a a\\b C:\\a\\b a/b/ C:/a/ //srv/share/].each do |p|
  t("dirname/basename/extname #{p.inspect}") { [File.dirname(p), File.basename(p), File.extname(p)] }
end
t('join') { [File.join('C:/', 'x'), File.join('C:/a\\', 'x'), File.join('C:/a', '\\x'), File.join('a', '/x'), File.join('//srv/share', 'x'), File.join('C:/a', 'C:\\foo')] }
['C:/a/b', 'C:/', '//srv/share/a/b', '//srv/share', '//srv', 'C:\\a\\b'].each do |p|
  t("ascend #{p.inspect}") { a = []; Pathname.new(p).expand_path.ascend { |d| a << [d.to_s, (d + 'Gemfile').to_s] }; a }
end
[%w[C:/a/b C:/a/c], %w[C:/A/b c:/a/c], %w[D:/a C:/a], %w[C:/a C:/a/b], %w[//s/h/a //s/h/b], %w[//s/h/a C:/b], %w[C:/ab/x C:/a], %w[C:/x C:/]].each do |a, b|
  t("relative #{a} from #{b}") { Pathname.new(a).relative_path_from(Pathname.new(b)).to_s }
end
fl = File::FNM_PATHNAME | File::FNM_EXTGLOB
[['**/*.rb', 'a\\b.rb'], ['**/*.rb', 'C:/a/b.rb'], ['**/*.rb', '//s/h/b.rb'], ['*.rb', 'A.RB'], ['a\\b.rb', 'a/b.rb'], ['a\\b.rb', 'ab.rb'], ['A.rb', 'a.rb'], ['C:/a/**/*', 'C:/a/x/y.rb'], ['C:/a/**/*', 'c:/a/x/y.rb'], ['**/a/*', 'C:/x/a/b'], ['*.rb', 'a\\b.rb'], ['[a-z].rb', 'B.rb'], ['?', '\\']].each do |a, b|
  t("fnmatch #{a.inspect} #{b.inspect}") { [File.fnmatch?(a, b, fl), File.fnmatch?(a, b, fl | File::FNM_DOTMATCH)] }
end
g = File::FNM_DOTMATCH
t('glob *') { Dir.glob("#{base}/Proj/*", g) }
t('glob */') { Dir.glob("#{base}/Proj/*/", g) }
t('glob lower base') { Dir.glob("#{base.downcase}/proj/*", g) }
t('glob literal') { Dir.glob("#{base}/proj/LIB/*", g) }
t('Pathname.glob gemspec') { Pathname.glob("#{Dir.pwd}/*.gemspec").map(&:to_s) }
t('glob root C:/*/') { Dir.glob('C:/*/', g) }
t('glob root C://*/') { [Dir.glob('C://*/', g).first(3), Dir.glob('C:/*', g).first(3)] }
t('exist nocase') { [File.exist?('A.RB'), Pathname('LIB').exist?, File.exist?('a.rb.'), File.exist?('a.rb ')] }
t('realpath') { [File.realpath('LIB/FOO.RB'), File.realpath('.')] }
# The working directory's spelling.
cwd = ->(dir) {
  rb = 'require "open3"; o, s = Open3.capture2("cmd", "/u", "/d", "/c", "cd", binmode: true); print Dir.pwd.inspect, " | ", File.expand_path("a").inspect, " | ", o.dup.force_encoding("UTF-16LE").encode("UTF-8").inspect, " | ", File.realpath(".").inspect, " | ", ENV["PWD"].inspect'
  o, _e, _s = Open3.capture3(RbConfig.ruby, '-e', rb, chdir: dir); o
}
puts "cwd as is: #{cwd.call("#{base}/Proj")}"
puts "cwd lower: #{cwd.call("#{base.downcase}/proj")}"
puts "cwd C: lower: #{cwd.call('c:/windows')}"
puts "cwd C:/PROGRA~1: #{cwd.call('C:/PROGRA~1')}"
puts "cwd root: #{cwd.call('C:/')}"
system("cmd /d /c mklink /J \"#{base.tr('/', '\\')}\\junc\" \"#{base.tr('/', '\\')}\\Proj\"")
system("cmd /d /c mklink /D \"#{base.tr('/', '\\')}\\sym\" \"#{base.tr('/', '\\')}\\Proj\"")
puts "cwd junction: #{cwd.call("#{base}/junc")}"
puts "cwd symlink: #{cwd.call("#{base}/sym")}"
system("subst X: \"#{base.tr('/', '\\')}\"")
puts "cwd subst: #{cwd.call('X:/Proj')}"
puts "cwd subst root: #{cwd.call('X:/')}"
unc = "//localhost/#{base.sub(':', '$')}/Proj"
puts "cwd unc: #{cwd.call(unc) rescue $!}"
FileUtils.mkdir_p("#{base}/caf\u00e9 \u4e2d")
puts "cwd unicode: #{cwd.call("#{base}/caf\u00e9 \u4e2d")}"
t('symlink?') { [File.symlink?("#{base}/junc"), File.symlink?("#{base}/sym"), File.symlink?("#{base}/junc/"), File.realpath("#{base}/junc"), File.realpath("#{base}/sym")] }
t('glob links') { Dir.glob("#{base}/*/", g) }
t('expand short') { File.expand_path('C:/PROGRA~1') }
t('expand short sub') { File.expand_path('C:/PROGRA~1/x') }
system('subst X: /D')
