# frozen_string_literal: true

def kept(x)
  if true # always
    # the body
    x.call # the call
    # after the call
  else
    # never
    x.other
  end
end

def kept_else(x)
  if false
    x.one
  else
    # the else body
    x.two
    # after two
  end
end

def kept_unless(x)
  unless false
    # in unless
    x.one
  end
end

def kept_rhs(y)
  true && # first
    y.call
end

def kept_body(x)
  begin
    # first in the body
    x.one
    # between
    x.two
  end while false
end
