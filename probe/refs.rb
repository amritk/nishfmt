# Runs `rubocop -a` over this repository's Ruby cases on Windows and keeps
# each file it leaves and the status it would exit with.
require 'fileutils'
require 'json'
require 'open3'
ws = Dir.pwd
out = "#{ws}/probe-out"
FileUtils.mkdir_p(out)
RC = ['ruby', '-S', 'rubocop', '-a', '--cache', 'false']
def bin(p, s = nil) = s ? File.binwrite(p, s) : File.binread(p)
# Every single-file case, as it is (lf) and with its newlines as CRLF (crlf).
%w[lf crlf].each do |mode|
  d = "#{ws}/probe-refs/#{mode}"
  FileUtils.rm_rf(d)
  FileUtils.mkdir_p(d)
  bin("#{d}/.rubocop.yml", bin('tests/cases/ruby/.rubocop.yml'))
  srcs = Dir['tests/cases/ruby/*'].select { |f| File.file?(f) && !f.end_with?('.expected') } +
         Dir['tests/cases/worker/ruby*/*.rb'].map { |f| f }
  names = srcs.map do |f|
    n = f.include?('/worker/') ? "w_#{File.basename(File.dirname(f))}__#{File.basename(f)}" : File.basename(f)
    s = bin(f)
    s = s.gsub(/(?<!\r)\n/n, "\r\n") if mode == 'crlf'
    bin("#{d}/#{n}", s)
    n
  end
  Dir.chdir(d) do
    o, e, st = Open3.capture3(*RC, '--format', 'json', *names)
    puts "#{mode}: exit #{st.exitstatus}, #{names.size} files"
    bin("#{out}/#{mode}.json", o)
    bin("#{out}/#{mode}.err", e)
  end
  FileUtils.cp_r(d, "#{out}/#{mode}")
end
