# frozen_string_literal: true

# A class that defines its reader on demand.
class Holder
  def self.define(now)
    if now
      return \
        def name # the name
          @name
        end
    end
    :later
  end
end
p Holder.define(true)
