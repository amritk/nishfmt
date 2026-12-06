# frozen_string_literal: true

CORRECT = with_tz('Asia/Tokyo') do
  if Time.local(1951, 5, 6, 12, 0, 0).dst? # noon, DST
    if Time.local(1951, 5, 6, 1, 0, 0).dst? # DST with fixed tzdata
      Time.local(1951, 9, 8, 23, 0, 0).dst? ? '2018f' : '2018e'
    end
  end # outer
end

def check(a, b)
  if a # first
    # about b
    if b
      run
    end
  end
end
