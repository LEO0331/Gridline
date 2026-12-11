import methodology from './data/scenarioMethodology.json';

/** @param {number} value @param {number} min @param {number} max */
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
/** @param {unknown} value @param {number} min @param {number} max */
const boundedNumber = (value, min, max) => {
  const number = Number(value);
  return clamp(Number.isFinite(number) ? number : 0, min, max);
};

export const scenarioRegions = methodology.regions;

/** @typedef {{region?: string, powerDelayMonths?: unknown, availablePowerPctChange?: unknown, demandPctChange?: unknown, capexPctChange?: unknown, regulatoryPressureDelta?: unknown}} ScenarioInput */
/** @param {ScenarioInput} [input] */
export function normalizeScenario(input = {}) {
  return {
    region: input.region !== undefined && scenarioRegions.includes(input.region) ? input.region : 'All regions',
    powerDelayMonths: boundedNumber(input.powerDelayMonths, 0, 24),
    availablePowerPctChange: boundedNumber(input.availablePowerPctChange, -30, 30),
    demandPctChange: boundedNumber(input.demandPctChange, -20, 30),
    capexPctChange: boundedNumber(input.capexPctChange, -20, 30),
    regulatoryPressureDelta: boundedNumber(input.regulatoryPressureDelta, -20, 40),
  };
}

/** @param {ScenarioInput} [input] */
export function runScenarioModel(input = {}) {
  return {
    methodologyVersion: methodology.version,
    status: methodology.status,
    input: normalizeScenario(input),
  };
}
