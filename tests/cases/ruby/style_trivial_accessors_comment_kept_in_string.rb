# frozen_string_literal: true

# A class whose accessors are defined in strings.
class Holder
  label = "a
  #{def name=(name) # the name
    @name = name
  end}"
  puts <<~TEXT, label
    #{def size # the size
      @size
    end}
  TEXT
end
