# coding: US-ASCII
a = /\x9F/
b = /\xc2 \xa1/
c = /\xa1\xa1/e
d = /\xff/s
e = /\M-a/
f = /#{a}\xff/
puts( a, b, c, d, e, f )
puts "ok" if [ a, b ].any?
