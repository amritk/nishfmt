# frozen_string_literal: true

def check(exits, recorded_exits)
  if exits != :any &&
     exits != recorded_exits &&
     (exits.keys != recorded_exits.keys || !exits.all? { |k, v| v === recorded_exits[k] }) # triple-equal checks range membership or integer equality
    flunk 'x'
  end
end

def negate(y)
  ! # why not
    y
end
