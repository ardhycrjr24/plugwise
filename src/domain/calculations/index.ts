/** Public entry of the calculation layer (design §14). `energyOf` stays internal (design §4.2). */
export * from './billing-period';
export * from './chart-data';
export * from './comparison';
export * from './cost';
export { calculateApplianceEnergy, calculateTotalEnergy } from './energy';
export * from './guards';
export * from './ordering';
export * from './overrides';
export * from './summary';
