export interface CurrencyRiskInput {
  sigmaLocal: number;
  sigmaFx: number;
  rho: number;
  expectedLocal: number;
  expectedFx: number;
  hedgeRatio: number;
  forwardCarry: number;
  effectiveAversion: number;
}

export function analyzeCurrencyRisk(input: CurrencyRiskInput) {
  const {
    sigmaLocal,
    sigmaFx,
    rho,
    expectedLocal,
    expectedFx,
    hedgeRatio,
    forwardCarry,
    effectiveAversion,
  } = input;

  const h = Math.min(1, Math.max(0, hedgeRatio));
  const cov = rho * sigmaLocal * sigmaFx;
  const directFxVariance = sigmaFx * sigmaFx;
  const diversificationEffect = 2 * cov;

  const varianceAt = (ratio: number) =>
    Math.max(
      0,
      sigmaLocal * sigmaLocal +
        Math.pow(1 - ratio, 2) * directFxVariance +
        2 * (1 - ratio) * cov
    );

  const volUnhedged = Math.sqrt(varianceAt(0));
  const volFullHedge = Math.sqrt(varianceAt(1));
  const volAtH = Math.sqrt(varianceAt(h));

  const rhoBeatFull = sigmaLocal > 0 ? -sigmaFx / (2 * sigmaLocal) : 0;
  const rhoZeroHedge = sigmaLocal > 0 ? -sigmaFx / sigmaLocal : 0;

  const hStarMvUnconstrained = sigmaFx > 0 ? 1 + cov / directFxVariance : 1;
  const hStarMv = Math.min(1, Math.max(0, hStarMvUnconstrained));

  const returnMotive =
    sigmaFx > 0 && effectiveAversion > 0
      ? (forwardCarry - expectedFx) / (effectiveAversion * directFxVariance)
      : 0;
  const hStarMeanVarUnconstrained = hStarMvUnconstrained + returnMotive;
  const hStarMeanVar = Math.min(1, Math.max(0, hStarMeanVarUnconstrained));

  const expectedFirstOrder = expectedLocal + (1 - h) * expectedFx + h * forwardCarry;
  const expectedExact =
    expectedLocal +
    (1 - h) * expectedFx +
    expectedLocal * expectedFx +
    (1 - h) * cov +
    h * forwardCarry;

  let regime: string;
  if (rho <= rhoZeroHedge) {
    regime = 'Strong natural hedge (0% minimum-variance hedge optimal)';
  } else if (rho < rhoBeatFull) {
    regime = 'Partial natural hedge (unhedged beats full hedge, partial hedge optimal)';
  } else if (rho < 0) {
    regime = 'Weak negative correlation (direct FX risk dominates insurance effect)';
  } else {
    regime = 'Amplifying currency risk (positive equity–FX correlation)';
  }

  return {
    sigmaLocal,
    sigmaFx,
    rho,
    covariance: cov,
    directFxVariance,
    diversificationEffect,
    volUnhedged,
    volFullHedge,
    volAtH,
    volAtOptimalMv: Math.sqrt(varianceAt(hStarMv)),
    volAtOptimalMeanVar: Math.sqrt(varianceAt(hStarMeanVar)),
    rhoBeatFull,
    rhoZeroHedge,
    unhedgedBeatsFullHedge: volUnhedged < volFullHedge,
    hStarMvUnconstrained,
    hStarMv,
    returnMotive,
    hStarMeanVarUnconstrained,
    hStarMeanVar,
    expectedFirstOrder,
    expectedExact,
    regime,
    varianceAt,
  };
}

export function analyzeParityAndCarry(
  spot: number,
  cadRf: number,
  usdRf: number,
  uipBeta = -0.565
) {
  const forwardRate = spot * ((1 + cadRf) / (1 + usdRf));
  const forwardCarry = forwardRate / spot - 1;
  const uipExpectedFx = (cadRf - usdRf) / (1 + usdRf);
  const empiricalExpectedFx = uipBeta * (cadRf - usdRf);
  const interestDifferential = usdRf - cadRf;
  const expectedCarryTrade = interestDifferential + empiricalExpectedFx;
  const coveredCarryCheck = (1 + usdRf) * (forwardRate / spot) - (1 + cadRf);

  return {
    spot,
    forwardRate,
    forwardCarry,
    cadRf,
    usdRf,
    uipBeta,
    uipExpectedFx,
    empiricalExpectedFx,
    interestDifferential,
    expectedCarryTrade,
    coveredCarryCheck,
  };
}
