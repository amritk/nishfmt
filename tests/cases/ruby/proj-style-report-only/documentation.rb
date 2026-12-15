# frozen_string_literal: true

# rubocop:disable Style/Documentation
class Undocumented
  def one  = 1
end
# rubocop:enable Style/Documentation

# rubocop:disable Style/Documentation
class Outer::Undocumented
  def two = 2
end
# rubocop:enable Style/Documentation

# rubocop:disable Style/Documentation
class Other
  def three = 3
end
# rubocop:enable Style/Documentation

# rubocop:disable Style/Documentation
module Undocumented::Helpers
  def four = 4
end
# rubocop:enable Style/Documentation
