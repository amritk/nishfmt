# Temporary: `nishfmt.exe -i` against `rubocop -a`, both on Windows, over a
# corpus with LF and with CRLF line endings: bytes and exit status per file.
require 'fileutils'
require 'open3'
exe, raw, part, parts = File.expand_path(ARGV[0]), File.expand_path(ARGV[1]), ARGV[2].to_i, ARGV[3].to_i
out = "#{Dir.pwd}/verify-out"
FileUtils.mkdir_p(out)
known = Dir['bench/corpus/expected/repos/rb.txt'].flat_map { |f| File.readlines(f, chomp: true) }.map { |l| l.sub(%r{\A\./}, '') }
RC = %w[ruby -S rubocop -a --cache false].freeze
all = Dir.glob('**/*', File::FNM_DOTMATCH, base: raw).select { |f| File.file?("#{raw}/#{f}") && f != '.rubocop.yml' && !f.end_with?('/.rubocop.yml') }.sort
files = all.each_with_index.select { |_, i| i % parts == part }.map(&:first)
def par(list, n)
  q = Queue.new
  list.each { |x| q << x }
  q.close
  Array.new(n) { Thread.new { while (x = q.pop) do yield x end } }.each(&:join)
end
bad = 0
%w[lf crlf].each do |mode|
  a, b = %w[ref ours].map { |d| "#{Dir.pwd}/v/#{mode}/#{d}" }
  [a, b].each do |d|
    FileUtils.mkdir_p(d)
    File.binwrite("#{d}/.rubocop.yml", "AllCops:\n  TargetRubyVersion: 3.3\n")
    files.each do |f|
      s = File.binread("#{raw}/#{f}")
      s = s.gsub(/(?<!\r)\n/n, "\r\n") if mode == 'crlf'
      FileUtils.mkdir_p(File.dirname("#{d}/#{f}"))
      File.binwrite("#{d}/#{f}", s)
    end
  end
  st = {}
  odd = {}
  lock = Mutex.new
  run = lambda do |batch|
    o, e, s = Open3.capture3(*RC, '--format', 'emacs', *batch, chdir: a)
    o = o.b.gsub("\r\n", "\n")
    e = e.b.gsub("\r\n", "\n")
    if batch.size > 1 && (![0, 1].include?(s.exitstatus) || e =~ /An error occurred|Infinite loop|BUG|rubocop\.rb|\(.*Error\)/n || o !~ /inspected|: |\A\s*\z/n)
      batch.each do |f|
        x = File.binread("#{raw}/#{f}")
        x = x.gsub(/(?<!\r)\n/n, "\r\n") if mode == 'crlf'
        File.binwrite("#{a}/#{f}", x)
      end
      batch.each { |f| run.call([f]) }
      next
    end
    lock.synchronize do
      if batch.size == 1
        st[batch[0]] = s.exitstatus
        odd[batch[0]] = e[/An error occurred.*|Infinite loop.*|.*BUG.*/n] if e =~ /An error occurred|Infinite loop|BUG/n
      else
        batch.each { |f| st[f] = 0 }
        left = o.lines.reject { |l| l.include?('[Corrected]') }
        paths = left.filter_map { |l| l[/\A(.*?):\d+:\d+: [A-Z]: /n, 1] }.uniq
        paths.each do |p|
          f = p.sub("#{a}/".b, '')
          st[f.dup.force_encoding('UTF-8')] = 1
        end
      end
    end
  end
  par(files.each_slice(40).to_a, 4) { |x| run.call(x) }
  mine = {}
  par(files, 4) do |f|
    o, s = Open3.capture2e(exe, '-i', f, chdir: b)
    lock.synchronize { mine[f] = [s.exitstatus, o.b[/skipped .*/n]] }
  end
  same = skipped = 0
  files.each do |f|
    x = File.binread("#{a}/#{f}")
    y = File.binread("#{b}/#{f}")
    code, skip = mine[f]
    if skip && skip !~ /skipped 0/n
      skipped += 1
      File.open("#{out}/skipped.txt", 'a') { |h| h.puts "#{mode} #{f} #{skip} | rubocop #{st[f]} #{odd[f]}" }
      next
    end
    what = []
    what << 'BYTES' if x != y
    what << "STATUS rubocop=#{st[f]} nishfmt=#{code}" if st[f] != code
    if what.empty?
      same += 1
      next
    end
    bad += 1
    k = known.include?(f) ? 'known-on-linux' : 'NEW'
    puts "#{mode} #{k} #{f}: #{what.join(', ')} #{odd[f]}"
    d = "#{out}/#{mode}/#{f}"
    FileUtils.mkdir_p(File.dirname(d))
    File.binwrite("#{d}.ref", x)
    File.binwrite("#{d}.ours", y)
  end
  puts "== #{mode}: #{files.size} files, #{same} same, #{skipped} skipped"
end
puts "#{bad} differ"
