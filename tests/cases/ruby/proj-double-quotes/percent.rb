# frozen_string_literal: true

lower = %q(single)
upper = %Q(double)
bare = %(plain)
apostrophe = %q(it's)
quotes = %Q(say "hi")
lower_quotes = %q(say "hi")
not_code = %q{x #{y}}
tab = %Q[a\tb]
interpolated = %(#{lower} b)
single_quoted = %q('quoted')
words = %w[a b c]
symbols = %i[a b]
puts lower, upper, bare, apostrophe, quotes, lower_quotes, not_code, tab, interpolated, single_quoted
puts words, symbols
