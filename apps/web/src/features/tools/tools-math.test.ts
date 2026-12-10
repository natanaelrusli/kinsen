import { describe, expect, it } from 'vitest'
import { installmentPlan, loanPayment, savingsPerMonth, splitBill } from './tools-math'

describe('tools math', () => {
  it('splits a bill with tax, rounding up', () => {
    expect(splitBill(300_000, 3, 10)).toEqual({ grand: 330_000, perPerson: 110_000 })
    expect(splitBill(100_000, 3, 0).perPerson).toBe(33_334)
  })
  it('computes annuity and zero-rate loans', () => {
    expect(loanPayment(12_000_000, 0, 12).monthly).toBe(1_000_000)
    expect(loanPayment(12_000_000, 12, 12).monthly).toBe(1_066_185)
  })
  it('computes savings need and never goes negative', () => {
    expect(savingsPerMonth(10_000_000, 4_000_000, 12).monthly).toBe(500_000)
    expect(savingsPerMonth(1_000, 5_000, 6)).toEqual({ remaining: 0, monthly: 0 })
  })
  it('simulates a flat-rate installment with down payment and admin fee', () => {
    // 10jt - 20% DP = 8jt; 12% flat for 12 months = 960k interest; (8jt+960k)/12 = 746,667
    expect(installmentPlan(10_000_000, 20, 12, 50_000, 12)).toEqual({ principal: 8_000_000, monthly: 746_667, total: 9_010_004, extra: 1_010_004 })
    expect(installmentPlan(1_000_000, 0, 0, 0, 3).monthly).toBe(333_334)
  })
})
