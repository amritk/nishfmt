# frozen_string_literal: true

body = <<~TEXT
  plain 'body'
  and "double"
TEXT
raw = <<~'RAW'
  raw #{not_code} 'x'
RAW
squiggly = <<~"DQ"
  dq #{body + 'z'}
DQ
dash = <<-EOS
  dash #{raw.tr('a', 'b')}
  EOS
tail = <<~X.strip + 'tail'
  body
X
puts body, raw, squiggly, dash, tail
puts foo(<<~ARG, 'after')
  in a call
ARG
