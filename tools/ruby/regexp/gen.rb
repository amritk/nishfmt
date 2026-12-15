# Writes tools/ruby/regexp/cases.txt: patterns and subjects with Ruby's own
# Regexp.new(pattern).match?(subject), for tools/ruby/regexp/check.ts to hold
# src/ruby/cfgregexp.ts to. CI has no Ruby, so the file is committed.
#
#   LC_ALL=C.UTF-8 ruby tools/ruby/regexp/gen.rb > tools/ruby/regexp/cases.txt
#
# Run it on Ruby 3.3. Each line is a kind, hex bytes, and after a tab the Ruby
# inspect of them for a reader. `S <subject>` lines list the subjects, in
# order. `A <pattern> <answers>` is a pattern in the subset, which Ruby must
# compile, with one answer per subject: 1 or 0 for match?, E where Ruby raises
# ArgumentError on a subject that is not valid UTF-8. `R <pattern>` is one the
# subset refuses, whether or not Ruby compiles it. The random patterns and
# subjects come from the subset's grammar under a fixed seed, so every run
# writes the same file.

abort "Ruby 3.3 expected, got #{RUBY_VERSION}" unless RUBY_VERSION.start_with?("3.3.")
$VERBOSE = nil

SUBJECTS = [
  "", "a", "ab", "abc", "foo", "foo_bar", "foobar", "bar_foo", "test_x", "x_test", "test",
  "to_s", "initialize", "method_missing", "respond_to_missing?", "save!", "==", "<=>", "[]=",
  "a\n", "\na", "a\nb", "a\n\n", "\n", "a b", " a", "a\t", "A", "ABC", "Foo", "fooBar",
  "123", "a1", "_", "x9y", "aaa", "aaaa", "abab", "ba", "aab", "-", "a-b", "]", "[", "{", "}",
  ".", "\\", "/", "é", "aé", "éa", "日本語", "café", " ", " ", "😀", "a😀b",
  "\0", "a\0b", "\u000b", "\r\n", "x" * 40, "ab" * 20 + "c", "lib/foo/bar.rb", "spec/a_spec.rb",
  "Gemfile", "foo.gemspec", "\xff".b.force_encoding("UTF-8"), "a\xc3".b.force_encoding("UTF-8"),
  "\xed\xa0\x80".b.force_encoding("UTF-8"), "\xc0\x80".b.force_encoding("UTF-8")
].freeze

# Patterns in the subset, each run against every subject.
ACCEPT = [
  "", "a", "abc", "foo", "^foo", "foo$", "^foo$", "\\Afoo\\z", "\\Afoo\\Z", "^test_", "_test$",
  "\\Atest_", "\\?\\z", "!\\z", "\\A==\\z", "^[a-z_]+$", "^[a-z]+_[a-z]+$", "\\A[A-Z]", "[A-Z]",
  "^(foo|bar)$", "foo|bar", "(?:foo|bar)_baz", "a|", "|a", "|", "()", "(?:)", "(a)", "((a))",
  ".", "^.$", "^..$", ".*", "^.*$", "a.c", "a.*c", "a.+c", "a.?c", "\\.", "\\.rb\\z", "_spec\\.rb$",
  "a*", "a+", "a?", "a*?", "a+?", "a??", "^a*$", "^a+$", "^a?$", "^a*?$", "^a{2}$", "^a{2,}$",
  "^a{2,3}$", "^a{,2}$", "^a{0}$", "^a{0,0}$", "a{2,3}?", "a{2,}?", "a{,2}?", "^(ab)+$", "^(ab)*$",
  "^(a|b)*$", "^(a*)*$", "^(a*)+$", "^(a?)*$", "^(a|ab)(c|bcd)?$", "(a*)*b", "(a+)+b", "(a|a)*c",
  "\\d", "\\D", "\\w", "\\W", "\\s", "\\S", "\\h", "\\H", "^\\d+$", "^\\w+$", "^\\s*$", "^\\h+$",
  "[\\d]", "[\\D]", "[\\w]", "[\\W]", "[\\s]", "[\\S]", "[\\h]", "[\\H]", "[^\\d]", "[^\\W]",
  "[\\d_]", "[\\w-]", "[-\\w]", "[a-c\\d]", "[^a-z]", "[^a]", "[a]", "[abc]", "[a-z]", "[a-zA-Z0-9_]",
  "[-a]", "[a-]", "[^-a]", "[\\-]", "[\\]]", "[\\[]", "[\\\\]", "[\\^]", "[a^]", "[.]", "[*+?{}()|$]",
  "[\\n]", "[\\t\\n]", "[\\n-\\r]", "[\\b]", "[\\x41-\\x43]", "[\\u00e9]", "[é-ë]", "[^é]", "[日本]",
  "[\\u{41 42}]", "[\\0]", "[\\x00-\\x7f]", "[^\\x00-\\x7f]", "^[^\\n]*$", "[a-a]",
  "\\n", "\\t", "\\r", "\\f", "\\v", "\\a", "\\e", "\\0", "\\00", "\\000", "\\0000", "\\012", "\\08",
  "\\x41", "\\x4", "\\x4g", "\\x7f", "\\u0041", "\\u00e9", "\\u{e9}", "\\u{41 42}", "\\u{ 41}",
  "\\u{41 }", "\\u{0041}", "\\u{1F600}", "\\u3042", "é", "日本", "😀", "a😀b", "\\/", "\\-", "\\ ",
  "\\#", "\\!", "\\=", "\\<", "\\>", "\\\\", "\\*", "\\+", "\\?", "\\(", "\\)", "\\[", "\\]",
  "\\{", "\\}", "\\|", "\\^", "\\$", "\\.", "\\~", "\\%", "\\&", "\\@", "\\'", "\\\"", "\\_", "\\,",
  "\\;", "\\:", "\\`", "]", "}", "a]", "a}", "^$", "$^", "^", "$", "\\A", "\\z", "\\Z", "a\\Z",
  "a$", "^a", "\\n^", "a\\n^", "$\\n", "a$\\n", "\\Z\\n", "\\z\\n", "^\\n", "\\n$", "^$\\n^$",
  "(^a|b$)", "(?:^|_)foo", "foo(?:$|_)", "x*\\z", "(a|b|c|d)", "^(?:a|b)+?c$", "^\\s+|\\s+$",
  "\\A\\s*\\z", "^ *$", "a b", " ", "\t", "\n", "#", "/", "-", "=", "<=>", "\\[\\]=", "\\Ato_",
  "^(get|set)_[a-z]+$", "_(id|ids)$", "\\Ahas_", "\\Ais_", "_at\\z", "^[A-Z][A-Z0-9_]*$",
  "^[a-z][a-z0-9_]*[?!=]?$", "(?:(?:a|b)c)+d", "a{1000}", "^(a{2}){2}$", "(a{2,3}){2}", "a{3}b{2}c?",
  "[\\--a]", "[\\x41-\\u0043]", "[\\u0041-\\u{43}]", "[\\0-\\x1f]", "[\\n-\\x20]", "(){3}",
  "((){1000}){1000}", "[^\\s\\d]", "[\\S\\s]", "\\u{41}{2}", "\\x41{2}", "\\0{2}", "\\t{2,}",
  "[\\u{41}]", "[\\u{41}-C]", "(((){1000}){1000}){1000}"
].freeze

# Patterns outside the subset: Ruby's errors and the forms the subset refuses.
REFUSE = [
  "(", ")", "a)", "(a", "(?", "(?i)a", "(?i:a)", "(?m)a", "(?x)a", "(?-i)a", "(?=a)", "(?!a)",
  "(?<=a)", "(?<!a)", "(?>a)", "(?<n>a)", "(?'n'a)", "(?#c)", "(?~a)", "(?<n>a)\\k<n>", "(a)\\1",
  "\\1", "\\7", "\\9", "\\10", "\\k<a>", "\\g<0>", "\\b", "\\B", "\\bfoo\\b", "\\G", "\\K", "\\R",
  "\\X", "\\N", "\\O", "\\p{Alpha}", "\\P{Alpha}", "\\p{^Alpha}", "\\pL", "\\cA", "\\C-a",
  "\\M-a", "\\c", "\\x", "\\xg", "\\x80", "\\xff", "\\xc3\\xa9", "\\u12", "\\u{}", "\\u{110000}",
  "\\ud800", "\\u{d800}", "\\u{0000041}", "\\u{41", "\\u{41 42}*", "\\y", "\\q", "\\é", "\\\t",
  "\\", "a\\", "[", "[a", "[]", "[^]", "[]a]", "[^]a]", "[[:alpha:]]", "[[:^alpha:]]", "[a[b]]",
  "[a&&b]", "[a-z&&[^aeiou]]", "[z-a]", "[a-\\d]", "[\\d-z]", "[\\w-z]", "[a-z-9]", "[a--]",
  "[--a]", "[\\A]", "[\\z]", "[\\p{Alpha}]", "[\\u{41 42}-z]", "*", "+", "?", "*a", "+a", "?a",
  "{2}", "a{", "a{x}", "a{,}", "a{ 1}", "a{1 }", "a{1,2,3}", "{", "a{2,1}", "a{100001}", "a{1001}",
  "a**", "a*+", "a++", "a?+", "a+*", "a??*", "a{2}?", "a{2}+", "a{2}*", "a{2,3}+", "a*{2}", "^*",
  "$+", "\\A*", "\\z?", "\\Z{2}", "(?:a|b", "a|b)", "a(?:", "\xff".b.force_encoding("UTF-8"),
  "a\xc3".b.force_encoding("UTF-8"), "\xed\xa0\x80".b.force_encoding("UTF-8"),
  "\xc0\x80".b.force_encoding("UTF-8"), "(" * 65 + ")" * 65, "(a{1000}){1000}", "[a-\\-]", "[a-\\]]", "((((a*){1000}){1000}){1000}){1000}"
].freeze

# A random pattern from the subset's grammar, `depth` levels of groups deep.
def rand_atom(rng, depth)
  case rng.rand(16)
  when 0..4 then %w[a b c _ x 1 é - = ! ?].map { |c| c == "?" ? "\\?" : c }[rng.rand(11)]
  when 5 then "."
  when 6 then %w[\\d \\w \\s \\h \\D \\W \\S \\H][rng.rand(8)]
  when 7 then rand_class(rng)
  when 8 then %w[\\n \\. \\- \\x61 \\u00e9 \\0 \\t \\/][rng.rand(8)]
  when 9, 10
    return "a" if depth > 2
    "(#{rng.rand(2).zero? ? "" : "?:"}#{rand_alt(rng, depth + 1)})"
  else %w[a b ab ba][rng.rand(4)]
  end
end

def rand_class(rng)
  items = ["a", "b", "c", "a-c", "x-z", "0-9", "_", "\\d", "\\w", "\\s", "\\n", "é", "é-ë", "\\]", "\\\\", "^", ".", "*"]
  body = Array.new(1 + rng.rand(3)) { items[rng.rand(items.size)] }
  body.shift while body.first == "^"
  body = ["a"] if body.empty?
  "[#{rng.rand(4).zero? ? "^" : ""}#{body.join}]"
end

def rand_quant(rng)
  case rng.rand(14)
  when 0 then "*"
  when 1 then "+"
  when 2 then "?"
  when 3 then "*?"
  when 4 then "+?"
  when 5 then "??"
  when 6 then "{#{rng.rand(3)}}"
  when 7 then "{#{rng.rand(2)},}"
  when 8 then a = rng.rand(3); "{#{a},#{a + rng.rand(3)}}"
  when 9 then "{,#{rng.rand(3)}}"
  else ""
  end
end

def rand_cat(rng, depth)
  parts = Array.new(rng.rand(4)) do
    case rng.rand(12)
    when 0 then %w[^ $ \\A \\z \\Z][rng.rand(5)]
    else rand_atom(rng, depth) + rand_quant(rng)
    end
  end
  parts.join
end

def rand_alt(rng, depth)
  Array.new(rng.rand(4).zero? ? 2 + rng.rand(2) : 1) { rand_cat(rng, depth) }.join("|")
end

def rand_subject(rng, len = rng.rand(7))
  alphabet = ["a", "b", "c", "_", "x", "1", "é", "-", "=", "!", "?", "\n", " ", ".", "]", "\\", "0", "z", "ë"]
  Array.new(len) { alphabet[rng.rand(alphabet.size)] }.join
end

def hex(s)
  s.empty? ? "-" : s.unpack1("H*")
end

def answer(re, subj)
  re.match?(subj) ? "1" : "0"
rescue ArgumentError
  "E"
end

rng = Random.new(20261215)
# 60 short subjects, then 20 of 20 to 80 characters, drawn from their own
# seed so the patterns drawn after them stay the same.
short = Array.new(60) { rand_subject(rng) }
long_rng = Random.new(20261216)
long = Array.new(20) { rand_subject(long_rng, 20 + long_rng.rand(61)) }
subjects = (SUBJECTS + short + long).uniq
patterns = ACCEPT.dup
seen = patterns.to_h { |pat| [pat, true] }
while patterns.size < ACCEPT.size + 1500
  pat = rand_alt(rng, 0)
  next if seen.key?(pat)

  seen[pat] = true
  begin
    Regexp.new(pat)
  rescue RegexpError
    abort "the grammar made a pattern Ruby rejects: #{pat.inspect}"
  end
  patterns << pat
end

puts "# Generated by tools/ruby/regexp/gen.rb under Ruby #{RUBY_VERSION}; do not edit."
subjects.each { |subj| puts "S #{hex(subj)}\t#{subj.inspect}" }
patterns.each do |pat|
  re = Regexp.new(pat)
  puts "A #{hex(pat)} #{subjects.map { |subj| answer(re, subj) }.join}\t#{pat.inspect}"
end
REFUSE.each { |pat| puts "R #{hex(pat)}\t#{pat.inspect}" }
