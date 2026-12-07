# frozen_string_literal: true

def describe(value, items)
  puts <<~TEXT
    #{case value
      when *[1, # one
             2]
        'small'
      end}
    #{!   # negated
      items}
  TEXT
end
