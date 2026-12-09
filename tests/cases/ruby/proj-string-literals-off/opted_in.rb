# frozen_string_literal: true

before = 'one'
# rubocop:disable Style/StringLiterals
inside = 'two'
# rubocop:enable Style/StringLiterals
after = 'three'
same_line = 'four' # rubocop:disable Style/StringLiterals
puts before, inside, after, same_line
