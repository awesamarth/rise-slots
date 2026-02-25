"use client"

import { useState, useEffect, useRef } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { cn } from '@/lib/utils'

const SYMBOLS = ['🍒', '🍒', '🍒', '🍒', '🍋', '🍋', '🍋', '💎', '💎', '9️⃣']

// Map symbol index to display symbol
function getSymbol(index: number): string {
  if (index <= 3) return '🍒'
  if (index <= 6) return '🍋'
  if (index <= 8) return '💎'
  return '9️⃣'
}

// Get payout for symbol index
function getPayout(index: number): number {
  if (index <= 3) return 15  // Cherry
  if (index <= 6) return 30  // Lemon
  if (index <= 8) return 100 // Diamond
  return 500 // Lucky 9
}

type GameState = 'idle' | 'spinning' | 'result'

interface SlotMachineProps {
  onSpin: () => Promise<[number, number, number]>
  onResult?: (result: [number, number, number], isWin: boolean, payout: number) => void
  balance?: string
  rctBalance?: string
  hasMinted?: boolean
  onClaimRCT?: () => void
  onFaucet?: () => void
  isClaimingRCT?: boolean
  isConnected: boolean
  onCreateSession?: () => void
  isCreatingSession?: boolean
}

export function SlotMachine({ onSpin, onResult, balance, rctBalance, hasMinted, onClaimRCT, onFaucet, isClaimingRCT, isConnected, onCreateSession, isCreatingSession }: SlotMachineProps) {
  const [gameState, setGameState] = useState<GameState>('idle')
  const [reels, setReels] = useState<[number, number, number]>([0, 1, 2])
  const [spinning, setSpinning] = useState([false, false, false])
  const [lastWin, setLastWin] = useState<number | null>(null)

  const spinIntervals = useRef<(NodeJS.Timeout | null)[]>([null, null, null])

  const startSpin = async () => {
    if (gameState !== 'idle' || !isConnected) return

    setGameState('spinning')
    setSpinning([true, true, true])
    setLastWin(null)

    spinIntervals.current = reels.map((_, index) => {
      return setInterval(() => {
        setReels(prev => {
          const newReels = [...prev] as [number, number, number]
          newReels[index] = Math.floor(Math.random() * SYMBOLS.length)
          return newReels
        })
      }, 80)
    })

    try {
      const result = await onSpin()

      for (let i = 0; i < 3; i++) {
        await new Promise(resolve => setTimeout(resolve, 200))

        if (spinIntervals.current[i]) {
          clearInterval(spinIntervals.current[i]!)
          spinIntervals.current[i] = null
        }

        setReels(prev => {
          const newReels = [...prev] as [number, number, number]
          newReels[i] = result[i]
          return newReels
        })

        setSpinning(prev => {
          const newSpinning = [...prev]
          newSpinning[i] = false
          return newSpinning
        })
      }

      // Map numbers to symbols to check for win
      const symbol0 = getSymbol(result[0])
      const symbol1 = getSymbol(result[1])
      const symbol2 = getSymbol(result[2])

      const isWin = symbol0 === symbol1 && symbol1 === symbol2
      const payout = isWin ? getPayout(result[0]) : 0
      if (isWin) {
        setLastWin(result[0])
      }

      setGameState('result')
      onResult?.(result, isWin, payout)

      // If win, show result for 3 seconds; if loss, go back to idle immediately
      if (isWin) {
        await new Promise(resolve => setTimeout(resolve, 3000))
      }
      setGameState('idle')

    } catch (error) {
      console.error('Spin error:', error)
      spinIntervals.current.forEach(interval => {
        if (interval) clearInterval(interval)
      })
      setSpinning([false, false, false])
      setGameState('idle')
    }
  }

  useEffect(() => {
    return () => {
      spinIntervals.current.forEach(interval => {
        if (interval) clearInterval(interval)
      })
    }
  }, [])

  const isWin = gameState === 'result' && getSymbol(reels[0]) === getSymbol(reels[1]) && getSymbol(reels[1]) === getSymbol(reels[2])

  return (
    <div className="w-full max-w-4xl">
      {/* Main Slot Container */}
      <div className="relative">
        {/* Glow effect background */}
        <div className="absolute inset-0 bg-gradient-to-b from-[#4ade80]/10 to-transparent rounded-3xl blur-2xl"></div>

        <div className="relative bg-zinc-900 border border-zinc-800 rounded-3xl p-8 shadow-2xl">
          {/* Header Stats */}
          <div className="flex justify-between items-center mb-8">
            <div>
              <div className="text-zinc-500 text-sm">RCT Balance</div>
              <div className="text-2xl font-bold text-[#4ade80]">{rctBalance || '0'} RCT</div>
            </div>
            <div>
              <div className="text-zinc-500 text-sm text-right">Status</div>
              <div className={cn(
                "text-lg font-semibold",
                gameState === 'idle' && "text-zinc-400",
                gameState === 'spinning' && "text-yellow-400",
                gameState === 'result' && (isWin ? "text-[#4ade80]" : "text-zinc-400")
              )}>
                {gameState === 'idle' && 'Ready'}
                {gameState === 'spinning' && 'Spinning...'}
                {gameState === 'result' && (isWin ? 'WINNER!' : 'Try Again')}
              </div>
            </div>
          </div>

          {/* Reels Container */}
          <div className="relative mb-12">
            {/* Win line overlay */}
            {isWin && (
              <motion.div
                initial={{ scaleX: 0 }}
                animate={{ scaleX: 1 }}
                className="absolute top-1/2 left-0 right-0 h-1 bg-gradient-to-r from-transparent via-[#4ade80] to-transparent z-10"
              />
            )}

            <div className="grid grid-cols-3 gap-6">
              {reels.map((symbolIndex, reelIndex) => (
                <div key={reelIndex}>
                  {/* Reel Container */}
                  <div className={cn(
                    "relative bg-black rounded-2xl overflow-hidden border-2 transition-all duration-300",
                    spinning[reelIndex]
                      ? "border-yellow-500/50"
                      : isWin
                        ? "border-[#4ade80] slot-glow"
                        : "border-zinc-800"
                  )}>
                    {/* Reel Window */}
                    <div className="h-48 flex items-center justify-center relative overflow-hidden">
                      {/* Spinning blur effect */}
                      {spinning[reelIndex] && (
                        <div className="absolute inset-0 bg-gradient-to-b from-transparent via-white/10 to-transparent animate-pulse z-10" />
                      )}

                      {/* Symbol */}
                      <motion.div
                        key={`${reelIndex}-${symbolIndex}-${gameState}`}
                        initial={spinning[reelIndex] ? { y: -50, opacity: 0 } : false}
                        animate={{ y: 0, opacity: 1 }}
                        transition={{ type: "spring", stiffness: 200, damping: 20 }}
                        className={cn(
                          "text-8xl select-none transition-all duration-200",
                          spinning[reelIndex] && "blur-sm scale-110"
                        )}
                      >
                        {getSymbol(symbolIndex)}
                      </motion.div>

                      {/* Bottom gradient fade */}
                      <div className="absolute bottom-0 left-0 right-0 h-16 bg-gradient-to-t from-black to-transparent" />
                      <div className="absolute top-0 left-0 right-0 h-16 bg-gradient-to-b from-black to-transparent" />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Result Banner */}
          <AnimatePresence>
            {gameState === 'result' && isWin && lastWin !== null && (
              <motion.div
                initial={{ scale: 0.8, opacity: 0, y: 20 }}
                animate={{ scale: 1, opacity: 1, y: 0 }}
                exit={{ scale: 0.8, opacity: 0 }}
                className="mb-6"
              >
                <div className="bg-gradient-to-r from-[#4ade80]/20 via-[#4ade80]/30 to-[#4ade80]/20 border border-[#4ade80]/50 rounded-2xl p-6 text-center">
                  <div className="text-4xl font-black text-[#4ade80] mb-2">
                    +{getPayout(lastWin)} RCT!
                  </div>
                  <div className="text-zinc-400">
                    Triple {getSymbol(lastWin)} • Instant VRF Result
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Claim RCT / Create Session / Faucet / Spin Button */}
          {onCreateSession ? (
            <button
              onClick={onCreateSession}
              disabled={isCreatingSession}
              className="w-full h-16 rounded-2xl font-bold text-lg transition-all duration-200 bg-[#4ade80] hover:bg-[#22c55e] text-black shadow-lg shadow-[#4ade80]/20 hover:shadow-[#4ade80]/40 active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isCreatingSession ? (
                <span className="flex items-center justify-center gap-2">
                  <span className="w-2 h-2 bg-black rounded-full animate-pulse" />
                  Creating Session...
                </span>
              ) : (
                <>
                  <div className="flex items-center justify-center gap-2">
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <circle cx="12" cy="12" r="10" />
                      <polyline points="12 6 12 12 16 14" />
                    </svg>
                    Create Session Key to Play
                  </div>
                  <div className="text-xs font-normal mt-1 opacity-70">Enable popup-free spins for 7 days</div>
                </>
              )}
            </button>
          ) : onClaimRCT ? (
            <button
              onClick={onClaimRCT}
              disabled={isClaimingRCT}
              className="w-full h-16 rounded-2xl font-bold text-lg transition-all duration-200 bg-[#4ade80] hover:bg-[#22c55e] text-black shadow-lg shadow-[#4ade80]/20 hover:shadow-[#4ade80]/40 active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isClaimingRCT ? (
                <span className="flex items-center justify-center gap-2">
                  <span className="w-2 h-2 bg-black rounded-full animate-pulse" />
                  Claiming...
                </span>
              ) : (
                <>
                  <div className="flex items-center justify-center gap-2">
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                    Claim 1000 RCT
                  </div>
                  <div className="text-xs font-normal mt-1 opacity-70">One-time claim + auto-approve</div>
                </>
              )}
            </button>
          ) : onFaucet ? (
            <button
              onClick={onFaucet}
              disabled={isClaimingRCT}
              className="w-full h-16 rounded-2xl font-bold text-lg transition-all duration-200 bg-[#4ade80] hover:bg-[#22c55e] text-black shadow-lg shadow-[#4ade80]/20 hover:shadow-[#4ade80]/40 active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isClaimingRCT ? (
                <span className="flex items-center justify-center gap-2">
                  <span className="w-2 h-2 bg-black rounded-full animate-pulse" />
                  Getting RCT...
                </span>
              ) : (
                <>
                  <div className="flex items-center justify-center gap-2">
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                    Broke? Get More RCT 😅
                  </div>
                  <div className="text-xs font-normal mt-1 opacity-70">+1000 RCT • Only works when broke</div>
                </>
              )}
            </button>
          ) : (
            <button
              onClick={startSpin}
              disabled={gameState !== 'idle'}
              className={cn(
                "w-full h-16 rounded-2xl font-bold text-lg transition-all duration-200 relative overflow-hidden",
                gameState === 'idle'
                  ? "bg-[#4ade80] hover:bg-[#22c55e] text-black shadow-lg shadow-[#4ade80]/20 hover:shadow-[#4ade80]/40 active:scale-[0.98]"
                  : "bg-zinc-800 text-zinc-600 cursor-not-allowed border border-zinc-700"
              )}
            >
              {gameState === 'idle' && 'SPIN'}
              {gameState === 'spinning' && (
                <span className="flex items-center justify-center gap-2">
                  <span className="w-2 h-2 bg-yellow-400 rounded-full animate-pulse" />
                  SPINNING
                </span>
              )}
              {gameState === 'result' && (isWin ? 'WINNER!' : 'SPIN AGAIN')}
            </button>
          )}

          {/* VRF Badge */}
          <div className="mt-6 flex items-center justify-center gap-2 text-zinc-500 text-xs">
            <div className="w-2 h-2 bg-[#4ade80] rounded-full animate-pulse"></div>
            <span>Powered by RISE VRF • Provably Fair • 3ms Results</span>
          </div>
        </div>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-2 gap-4 mt-6">
        <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-4">
          <div className="text-zinc-500 text-xs mb-1">Cost Per Spin</div>
          <div className="text-xl font-bold text-zinc-200">10 RCT</div>
        </div>
        <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-4">
          <div className="text-zinc-500 text-xs mb-1">Max Win</div>
          <div className="text-xl font-bold text-yellow-400">500 RCT</div>
        </div>
      </div>
    </div>
  )
}
