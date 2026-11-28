/** Injectable time source (design 7.1). Tests pass a fixed or fake clock. */
export type Clock = () => Date;

export const systemClock: Clock = () => new Date();
