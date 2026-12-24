/-!
Models of `package_ref` in `src-tauri/src/nix/search.rs` and `packageAttribute`
in `src/lib/inspection.ts`. A key is the list of its dot-separated segments.
Both sides also reject keys longer than 1024, which counts the same characters
because every accepted character is ASCII.
-/

namespace PackageKey

def alnum (c : Char) : Bool := c.isAlphanum || c == '_'

def validSegment (segment : List Char) : Bool :=
  !segment.isEmpty && segment.all fun c => alnum c || c == '-' || c == '\''

/-- `split`, which returns one part more than there are separators. -/
def split (separator : Char) : List Char → List (List Char)
  | [] => [[]]
  | c :: rest =>
    if c = separator then [] :: split separator rest
    else match split separator rest with
      | [] => [[c]]
      | part :: parts => (c :: part) :: parts

/-- Dash-separated alphanumeric parts, of which there are at least two. -/
def validSystem (system : List Char) : Bool :=
  system.length ≤ 80 && system.contains '-' &&
    (split '-' system).all fun part => !part.isEmpty && part.all alnum

def isOutput (segment : List Char) : Bool :=
  segment == "legacyPackages".toList || segment == "packages".toList

/-- `package_ref`: the whole key is kept when it is accepted. -/
def packageRef (key : List (List Char)) : Option (List (List Char)) :=
  match key with
  | output :: system :: rest =>
    if isOutput output && (!validSystem system || rest.isEmpty) then none
    else if key.all validSegment then some key else none
  | _ => if key.all validSegment then some key else none

/-- `packageAttribute`: the output and the system are removed. -/
def packageAttribute (key : List (List Char)) : Option (List (List Char)) :=
  match key with
  | output :: system :: rest =>
    if isOutput output then
      if validSystem system && !rest.isEmpty && rest.all validSegment then some rest else none
    else if key.all validSegment then some key else none
  | _ => if key.all validSegment then some key else none

theorem isOutput_valid (segment : List Char) (h : isOutput segment = true) :
    validSegment segment = true := by
  simp only [isOutput, Bool.or_eq_true, beq_iff_eq] at h
  rcases h with rfl | rfl <;> decide

/-- Every character other than the separator is found in one of the parts. -/
theorem mem_split (separator c : Char) (hc : c ≠ separator) (s : List Char) (h : c ∈ s) :
    ∃ part ∈ split separator s, c ∈ part := by
  induction s with
  | nil => simp at h
  | cons d rest ih =>
    unfold split
    by_cases hd : d = separator
    . have hrest : c ∈ rest := by
        rcases List.mem_cons.mp h with rfl | hrest
        . exact absurd hd hc
        . exact hrest
      simpa [hd] using ih hrest
    . simp only [hd, ite_false]
      cases hs : split separator rest with
      | nil =>
        rcases List.mem_cons.mp h with rfl | hrest
        . simp
        . simpa [hs] using ih hrest
      | cons part parts =>
        rcases List.mem_cons.mp h with rfl | hrest
        . exact ⟨c :: part, by simp, by simp⟩
        . obtain ⟨found, hfound, hmem⟩ := ih hrest
          rw [hs] at hfound
          rcases List.mem_cons.mp hfound with rfl | hfound
          . exact ⟨d :: found, by simp, by simp [hmem]⟩
          . exact ⟨found, by simp [hfound], hmem⟩

theorem validSystem_valid (system : List Char) (h : validSystem system = true) :
    validSegment system = true := by
  simp only [validSystem, Bool.and_eq_true, List.all_eq_true] at h
  obtain ⟨⟨_, hdash⟩, hparts⟩ := h
  simp only [validSegment, Bool.and_eq_true, List.all_eq_true]
  refine ⟨by cases system <;> simp_all, fun c hmem => ?_⟩
  by_cases hc : c = '-'
  . simp [hc]
  . obtain ⟨part, hpart, hcp⟩ := mem_split '-' c hc system hmem
    simp [(hparts part hpart).2 c hcp]

/-- The install snippets are offered exactly for the keys that the backend accepts. -/
theorem same_keys (key : List (List Char)) :
    (packageAttribute key).isSome = (packageRef key).isSome := by
  unfold packageAttribute packageRef
  split
  . rename_i output system rest
    by_cases ho : isOutput output = true
    . by_cases hs : validSystem system = true
      . have hv := validSystem_valid system hs
        have hov := isOutput_valid output ho
        cases rest <;> simp [ho, hs, hv, hov]
        split <;> simp_all
      . simp [ho, hs]
    . simp [ho]
  . rfl

/-- An accepted key is passed on unchanged and holds only attribute characters. -/
theorem packageRef_safe (key result : List (List Char)) (h : packageRef key = some result) :
    result = key ∧ ∀ segment ∈ result, validSegment segment = true := by
  have accepted : key = result ∧ key.all validSegment = true := by
    unfold packageRef at h
    split at h
    . split at h
      . simp at h
      . split at h
        . exact ⟨Option.some.inj h, by assumption⟩
        . simp at h
    . split at h
      . exact ⟨Option.some.inj h, by assumption⟩
      . simp at h
  obtain ⟨rfl, hall⟩ := accepted
  exact ⟨rfl, List.all_eq_true.mp hall⟩

/-- No accepted segment can add flake reference syntax or a separate argument. -/
theorem validSegment_excludes (segment : List Char) (h : validSegment segment = true) :
    ∀ c ∈ ['#', '^', '/', '?', '.', ' ', '\n', '"', '$'], c ∉ segment := by
  simp only [validSegment, Bool.and_eq_true, List.all_eq_true] at h
  intro c hc hmem
  have := h.2 c hmem
  simp only [List.mem_cons, List.not_mem_nil, or_false] at hc
  rcases hc with rfl | rfl | rfl | rfl | rfl | rfl | rfl | rfl | rfl <;> revert this <;> decide

end PackageKey
