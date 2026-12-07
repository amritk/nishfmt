# frozen_string_literal: true

# Fetches specs.
class Fetcher
  def self.fetcher=(fetcher) # :nodoc:
    @fetcher = fetcher
  end

  def installing=(installing) # :nodoc:
    @installing = installing
  end

  def name
    # the name it was given
    @name
  end
end
