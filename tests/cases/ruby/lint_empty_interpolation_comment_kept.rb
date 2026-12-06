# frozen_string_literal: true

module UnicodeNormalize
  accents = "[a-z" \
    "]"
  REGEXP_C_STRING = "#{''  # composition exclusions
    }" \
    "|#{''  # decomposed Hangul syllables
    }" \
    "[a]?"
  REGEXP_K = "[a-z" \
    "]#{accents}*" \
    "|#{''  # characters that can be the result of a composition
    }" \
    "[A-Z]"
  OTHER = "a#{  # nothing here
  }b"
  LITERAL = "a#{1  # one
  }b"
end
