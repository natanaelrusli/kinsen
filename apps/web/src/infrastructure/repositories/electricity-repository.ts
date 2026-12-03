import type { DateOnly, TokenObservation } from '@kinsen/budget-domain'

export interface ElectricityRepository {
  getObservations(): Promise<TokenObservation[]>
  getMutationEpoch(): number
  saveObservation(observation: TokenObservation, position: number, today: DateOnly, replacingId?: string, expectedEpoch?: number): Promise<void>
  /** Replaces the whole history (restore). Assumes the caller validated it. */
  replaceAll(observations: TokenObservation[]): Promise<void>
  deleteObservation(id: string, today: DateOnly, expectedEpoch?: number): Promise<void>
}
