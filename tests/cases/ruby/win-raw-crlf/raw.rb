# frozen_string_literal: true

module Demo
  def self.pad
    'this text is too' \
    ' long'  \
      'x'
  end

  def self.tern(value)
    (value.nil?) ? 1 : 2
  end

  def self.cont(value)
    value + \
      1
  end
end

(ARGV.empty?) ? puts(1) : puts(2)
