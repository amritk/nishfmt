# frozen_string_literal: true

class << File
  # :markup: markdown
  #
  # call-seq:
  #   File.fnmatch(pattern, path, flags = 0) -> true or false
  def fnmatch(pattern, path, flags = 0)
  end
end if false

def show(ms)
  if false # show all events
    printf(" %-60s | %-60s\n", 'actual', 'expected')
  end
  ms
end

def test_line_trace
  iseq.line_trace_specify(1, true) # line 2
  iseq.line_trace_specify(3, true) # line 5
end if false # TODO: now, it is only for C APIs.

def kept(x)
  if true # always
    # the body
    x.call
  else
    # never
    x.other
  end
end

def kept_rhs(y)
  true && # first
    y.call
end
