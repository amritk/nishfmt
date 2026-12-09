# frozen_string_literal: true

apostrophe = 'it\'s'
quoted = 'say "hi"'
escaped = "say \"hi\""
tab = 'tab\there'
backslash = 'back\\slash'
trailing = 'trailing\\'
lone = '\\'
newline = '\n'
path = 'C:\\Users\\me'
hash = '#'
comment = 'a # b'
interpolation = '#{not_code}'
ivar = '#@ivar'
gvar = '#$gvar'
end_hash = 'tag#'
puts apostrophe, quoted, escaped, tab, backslash, trailing, lone, newline, path
puts hash, comment, interpolation, ivar, gvar, end_hash
