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

def dead_else(x)
  if true # always
    x.call
  else # never
    # not run
    x.other # nor this
  end # done
end

def dead_elsif(x)
  if x.a
    x.one
  elsif false # not this one
    # dead
    x.two
  else
    x.three
  end
end

def dead_loop(x)
  while false # never loops
    # dead
    x.one
  end
  y = if false # a value
        # dead value
        x.two
      end
  y
end
