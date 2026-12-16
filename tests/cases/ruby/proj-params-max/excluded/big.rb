# frozen_string_literal: true

# rubocop:disable Metrics/AbcSize, Metrics/BlockLength, Metrics/BlockNesting, Metrics/ClassLength, Metrics/CyclomaticComplexity, Metrics/MethodLength, Metrics/ModuleLength, Metrics/ParameterLists, Metrics/PerceivedComplexity
# Big breaks every Metrics cop.
module Big
  def self.n0 = 0
  def self.n1 = 1
  def self.n2 = 2
  def self.n3 = 3
  def self.n4 = 4
  def self.n5 = 5
  def self.n6 = 6
  def self.n7 = 7
  def self.n8 = 8
  def self.n9 = 9
  def self.n10 = 10
  def self.n11 = 11
  def self.n12 = 12
  def self.n13 = 13
  def self.n14 = 14
  def self.n15 = 15
  def self.n16 = 16
  def self.n17 = 17
  def self.n18 = 18
  def self.n19 = 19
  def self.n20 = 20
  def self.n21 = 21
  def self.n22 = 22
  def self.n23 = 23
  def self.n24 = 24
  def self.n25 = 25
  def self.n26 = 26
  def self.n27 = 27
  def self.n28 = 28
  def self.n29 = 29
  def self.n30 = 30
  def self.n31 = 31
  def self.n32 = 32
  def self.n33 = 33
  def self.n34 = 34
  def self.n35 = 35
  def self.n36 = 36
  def self.n37 = 37
  def self.n38 = 38
  def self.n39 = 39
  def self.n40 = 40
  def self.n41 = 41
  def self.n42 = 42
  def self.n43 = 43
  def self.n44 = 44
  def self.n45 = 45
  def self.n46 = 46
  def self.n47 = 47
  def self.n48 = 48
  def self.n49 = 49
  def self.n50 = 50
  def self.n51 = 51
  def self.n52 = 52
  def self.n53 = 53
  def self.n54 = 54
  def self.n55 = 55
  def self.n56 = 56
  def self.n57 = 57
  def self.n58 = 58
  def self.n59 = 59
  def self.n60 = 60
  def self.n61 = 61
  def self.n62 = 62
  def self.n63 = 63
  def self.n64 = 64
  def self.n65 = 65
  def self.n66 = 66
  def self.n67 = 67
  def self.n68 = 68
  def self.n69 = 69
  def self.n70 = 70
  def self.n71 = 71
  def self.n72 = 72
  def self.n73 = 73
  def self.n74 = 74
  def self.n75 = 75
  def self.n76 = 76
  def self.n77 = 77
  def self.n78 = 78
  def self.n79 = 79
  def self.n80 = 80
  def self.n81 = 81
  def self.n82 = 82
  def self.n83 = 83
  def self.n84 = 84
  def self.n85 = 85
  def self.n86 = 86
  def self.n87 = 87
  def self.n88 = 88
  def self.n89 = 89
  def self.n90 = 90
  def self.n91 = 91
  def self.n92 = 92
  def self.n93 = 93
  def self.n94 = 94
  def self.n95 = 95
  def self.n96 = 96
  def self.n97 = 97
  def self.n98 = 98
  def self.n99 = 99
  def self.n100 = 100
  def self.n101 = 101
  def self.n102 = 102
  def self.n103 = 103
  def self.n104 = 104


  # Huge is long.
  class Huge
    def tangled(a, b, c, d, e, f)
      if a
        puts a
        if b
          puts b
          if c
            puts c
            if d
              puts d
              x  = e && f
              puts x
            end
          end
        end
      end
      r0 = a ? a.foo(1).bar(2) : a.baz(3).qux(4)
      r1 = b ? b.foo(1).bar(2) : b.baz(3).qux(4)
      r2 = c ? c.foo(1).bar(2) : c.baz(3).qux(4)
      r3 = d ? d.foo(1).bar(2) : d.baz(3).qux(4)
      r4 = e ? e.foo(1).bar(2) : e.baz(3).qux(4)
      r5 = f ? f.foo(1).bar(2) : f.baz(3).qux(4)
      [r0, r1, r2, r3, r4, r5]
    end

    def each_item
      [1, 2].each do |i|
        puts i + 0
        puts i + 1
        puts i + 2
        puts i + 3
        puts i + 4
        puts i + 5
        puts i + 6
        puts i + 7
        puts i + 8
        puts i + 9
        puts i + 10
        puts i + 11
        puts i + 12
        puts i + 13
        puts i + 14
        puts i + 15
        puts i + 16
        puts i + 17
        puts i + 18
        puts i + 19
        puts i + 20
        puts i + 21
        puts i + 22
        puts i + 23
        puts i + 24
        puts i + 25
        puts i + 26
      end
    end

    def m0 = 0

    def m1 = 1

    def m2 = 2

    def m3 = 3

    def m4 = 4

    def m5 = 5

    def m6 = 6

    def m7 = 7

    def m8 = 8

    def m9 = 9

    def m10 = 10

    def m11 = 11

    def m12 = 12

    def m13 = 13

    def m14 = 14

    def m15 = 15

    def m16 = 16

    def m17 = 17

    def m18 = 18

    def m19 = 19

    def m20 = 20

    def m21 = 21

    def m22 = 22

    def m23 = 23

    def m24 = 24

    def m25 = 25

    def m26 = 26

    def m27 = 27

    def m28 = 28

    def m29 = 29

    def m30 = 30

    def m31 = 31

    def m32 = 32

    def m33 = 33

    def m34 = 34

    def m35 = 35

    def m36 = 36

    def m37 = 37

    def m38 = 38

    def m39 = 39

    def m40 = 40

    def m41 = 41

    def m42 = 42

    def m43 = 43

    def m44 = 44

    def m45 = 45

    def m46 = 46

    def m47 = 47

    def m48 = 48

    def m49 = 49

    def m50 = 50

    def m51 = 51

    def m52 = 52

    def m53 = 53

    def m54 = 54

    def m55 = 55

    def m56 = 56

    def m57 = 57

    def m58 = 58

    def m59 = 59

    def m60 = 60

    def m61 = 61

    def m62 = 62

    def m63 = 63

    def m64 = 64

    def m65 = 65

    def m66 = 66

    def m67 = 67

    def m68 = 68

    def m69 = 69
  end
end
# rubocop:enable Metrics/AbcSize, Metrics/BlockLength, Metrics/BlockNesting, Metrics/ClassLength, Metrics/CyclomaticComplexity, Metrics/MethodLength, Metrics/ModuleLength, Metrics/ParameterLists, Metrics/PerceivedComplexity
