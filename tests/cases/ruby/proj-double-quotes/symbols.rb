# frozen_string_literal: true

single = :'quoted'
double = :"double"
spaced = :'with space'
spaced_double = :"with space"
interpolated = :"a#{single}"
keys = { 'key': 1, "other": 2, 'x y': 3 }
apostrophe = :'it\'s'
percent = %s(sym)
quote = :'"'
puts single, double, spaced, spaced_double, interpolated, keys, apostrophe, percent, quote
