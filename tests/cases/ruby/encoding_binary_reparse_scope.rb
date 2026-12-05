# coding: binary
f((-0x11), 1)
g("\xFF")

def t
  f((-0x11), 1)
  g("\xFF")
end

def u
  f((-0x11), __LINE__)
  g("\xFF")
end

def v
  f((-0x11), 1)
end

def w
  f((-0x11), 1)
  g(:"\xFF")
end

class X
  def y = f((-0x11), "a\x41")
end

module Y
  def a
    f((-0x11), 1)
    g(/\xAA/)
  end

  def b
    f((-0x11), 1)
    g(/\xc2\xa1/)
  end
end
