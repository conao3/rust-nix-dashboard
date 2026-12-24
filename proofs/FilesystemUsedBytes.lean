import Std.Tactic.BVDecide

/-! Model of `filesystem_used_bytes` in `src-tauri/src/nix/store.rs`. -/

namespace FilesystemUsedBytes

/-- `u64::checked_sub`. -/
def checkedSub (a b : BitVec 64) : Option (BitVec 64) :=
  if b ≤ a then some (a - b) else none

/-- `u64::checked_mul`: multiplies in 128 bits and rejects a high half. -/
def checkedMul (a b : BitVec 64) : Option (BitVec 64) :=
  let wide := a.zeroExtend 128 * b.zeroExtend 128
  if wide.extractLsb' 64 64 = 0 then some (wide.extractLsb' 0 64) else none

def usedBytes (blocks free size : BitVec 64) : Option (BitVec 64) :=
  (checkedSub blocks free).bind (fun used => checkedMul used size)

theorem sub_does_not_wrap (blocks free : BitVec 64) (h : free ≤ blocks) :
    blocks - free ≤ blocks := by
  bv_decide

theorem checkedSub_eq_some (a b r : BitVec 64) :
    checkedSub a b = some r ↔ b.toNat ≤ a.toNat ∧ r.toNat = a.toNat - b.toNat := by
  unfold checkedSub
  split <;> rename_i h <;> rw [BitVec.le_def] at h
  . simp only [Option.some.injEq, ← BitVec.toNat_inj, BitVec.toNat_sub_of_le (BitVec.le_def.mpr h)]
    omega
  . simp [h]

theorem checkedMul_eq_some (a b r : BitVec 64) :
    checkedMul a b = some r ↔ r.toNat = a.toNat * b.toNat := by
  have ha := a.isLt
  have hb := b.isLt
  have hr := r.isLt
  have product : a.toNat * b.toNat < 2 ^ 128 :=
    calc a.toNat * b.toNat < 2 ^ 64 * 2 ^ 64 := Nat.mul_lt_mul'' ha hb
      _ = 2 ^ 128 := by decide
  have wide : (a.zeroExtend 128 * b.zeroExtend 128).toNat = a.toNat * b.toNat := by
    simp only [BitVec.truncate_eq_setWidth, BitVec.toNat_mul, BitVec.toNat_setWidth]
    rw [Nat.mod_eq_of_lt (a := a.toNat) (by omega), Nat.mod_eq_of_lt (a := b.toNat) (by omega),
      Nat.mod_eq_of_lt product]
  unfold checkedMul
  simp only [← BitVec.toNat_inj, BitVec.extractLsb'_toNat, wide, Nat.shiftRight_eq_div_pow]
  generalize a.toNat * b.toNat = n at *
  split <;> rename_i h <;> simp at h <;>
    simp only [Option.some.injEq, ← BitVec.toNat_inj, BitVec.extractLsb'_toNat, wide,
      Nat.shiftRight_eq_div_pow, reduceCtorEq, false_iff] <;> omega

/-- A result is the exact number of used bytes, so no step wraps around. -/
theorem usedBytes_exact (blocks free size r : BitVec 64) (h : usedBytes blocks free size = some r) :
    free.toNat ≤ blocks.toNat ∧ r.toNat = (blocks.toNat - free.toNat) * size.toNat := by
  unfold usedBytes at h
  obtain ⟨used, hsub, hmul⟩ := Option.bind_eq_some_iff.mp h
  obtain ⟨hle, hused⟩ := (checkedSub_eq_some ..).mp hsub
  exact ⟨hle, hused ▸ (checkedMul_eq_some ..).mp hmul⟩

/-- Every representable result is reported. -/
theorem usedBytes_complete (blocks free size : BitVec 64) (hle : free.toNat ≤ blocks.toNat)
    (hfit : (blocks.toNat - free.toNat) * size.toNat < 2 ^ 64) :
    (usedBytes blocks free size).isSome := by
  have hsub : checkedSub blocks free = some (blocks - free) := by
    simp [checkedSub, BitVec.le_def, hle]
  have hused := ((checkedSub_eq_some ..).mp hsub).2
  have hmul : checkedMul (blocks - free) size =
      some (BitVec.ofNat 64 ((blocks.toNat - free.toNat) * size.toNat)) := by
    rw [checkedMul_eq_some, hused, BitVec.toNat_ofNat, Nat.mod_eq_of_lt hfit]
  simp [usedBytes, hsub, hmul]

end FilesystemUsedBytes
