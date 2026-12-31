// Deterministic model selection for tests that drive the fake opencode fixture.
// Individual tests can still override or delete AUTOFACTORY_MODEL explicitly.
process.env.AUTOFACTORY_MODEL ||= 'test/fake-model'
