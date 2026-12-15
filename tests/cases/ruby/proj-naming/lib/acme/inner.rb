# rubocop:disable Naming/FileName
# frozen_string_literal: true

Acme = Module.new do
  # In a module built from a block.
  class Inner
  end
end
# rubocop:enable Naming/FileName
