# encoding: binary-mac
data = [ "\xff", "\x00" ]
if data.size > 0 then
  puts( data.join( "," ) )
end
x = /\xff\xfe/
puts x

def t
  f((-0x11), 1)
  g("\xFF")
end

def v
  f((-0x11), 1)
end
