# frozen_string_literal: true

module Literals
  LITERAL = "a#{1  # one
  }b"
  SYMBOL = "a#{:sym # a symbol
  }b"
  FLOAT = "a#{2.5 # a float
  }b#{x}"
end
