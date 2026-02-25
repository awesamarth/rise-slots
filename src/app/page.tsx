"use client"

import { useState, useEffect, useCallback, useRef } from 'react'
import { useAccount, useConnect, useBalance, useDisconnect, useWriteContract, useWaitForTransactionReceipt, useConnection, useConnectors, useChainId } from 'wagmi'
import { SlotMachine } from '@/components/SlotMachine'
import { motion } from 'framer-motion'
import { SLOT_MACHINE_ADDRESS, SLOT_MACHINE_ABI, RCT_TOKEN_ADDRESS, RCT_ABI } from '@/constants'
import { formatEther, encodeFunctionData, parseEther, decodeEventLog, createPublicClient, webSocket } from 'viem'
import { Hex, P256, PublicKey, Signature } from 'ox'
import { Hooks } from 'rise-wallet/wagmi'
import { useReadContract } from 'wagmi'
import { riseTestnet } from 'viem/chains'
import { shredActions } from 'shreds/viem'

// Create shreds client for event watching
const shredClient = createPublicClient({
  chain: riseTestnet,
  transport: webSocket('wss://testnet.riselabs.xyz/ws'),
}).extend(shredActions)

function storageKey(address: string) {
  return `rise_slots_${address}_session_key`
}

export default function Home() {
  const { address, isConnected, connector } = useConnection()
  const connectors = useConnectors()
  const { mutate } = useConnect()
  const { mutate: disconnect } = useDisconnect()
  const chainId = useChainId()
  const [mounted, setMounted] = useState(false)
  const [wins, setWins] = useState(0)
  const [losses, setLosses] = useState(0)
  const [copied, setCopied] = useState(false)
  const [isClaimingRCT, setIsClaimingRCT] = useState(false)

  // Session key state
  const [sessionPrivateKey, setSessionPrivateKey] = useState<string | null>(null)
  const [sessionPublicKey, setSessionPublicKey] = useState<string | null>(null)

  // Global results cache for SpinResult events
  const resultsCache = useRef(new Map<string, { result: [number, number, number], payout: bigint }>()).current

  const grantPermissions = Hooks.useGrantPermissions()
  const revokePermissions = Hooks.useRevokePermissions()
  const { data: permissions, refetch: refetchPermissions } = Hooks.usePermissions()

  // Find active session permission
  const activePermission = permissions?.find(
    (p) => sessionPublicKey && p.key.publicKey === sessionPublicKey && p.expiry > Math.floor(Date.now() / 1000)
  )
  const hasSession = !!activePermission && !!sessionPrivateKey

  const { data: balance } = useBalance({
    address: address,
    query: {
      enabled: !!address,
    }
  })

  // RCT token balance
  const { data: rctBalance, refetch: refetchRCT } = useReadContract({
    address: RCT_TOKEN_ADDRESS,
    abi: RCT_ABI,
    functionName: 'balanceOf',
    args: address ? [address] : undefined,
    query: {
      enabled: !!address,
    }
  })

  // Check if user has minted
  const { data: hasMinted, refetch: refetchHasMinted } = useReadContract({
    address: RCT_TOKEN_ADDRESS,
    abi: RCT_ABI,
    functionName: 'hasMinted',
    args: address ? [address] : undefined,
    query: {
      enabled: !!address,
    }
  })

  const { writeContractAsync } = useWriteContract()

  useEffect(() => setMounted(true), [])

  // Start watching for SpinResult events on mount
  useEffect(() => {
    const unwatch = shredClient.watchShreds({
      includeStateChanges: false,
      onShred: (shred) => {
        shred.transactions.forEach((tx) => {
          const spinResultLogs = tx.logs.filter(
            (log) =>
              log.address.toLowerCase() === SLOT_MACHINE_ADDRESS.toLowerCase() &&
              log.topics[0] === '0xc95f6b2ec3fb7d188682755102792da57a8ec34918faaab4b1b925f0c4556123'
          )

          spinResultLogs.forEach((log) => {
            try {
              const decoded = decodeEventLog({
                abi: SLOT_MACHINE_ABI,
                data: log.data,
                topics: log.topics,
              })

              if (decoded.eventName === 'SpinResult') {
                const requestId = decoded.args.requestId.toString()
                const result = decoded.args.result as [number, number, number]
                const payout = decoded.args.payout as bigint

                console.log('📦 Cached SpinResult for requestId:', requestId, 'result:', result, 'payout:', payout.toString())
                resultsCache.set(requestId, { result, payout })
              }
            } catch (error) {
              console.error('Error decoding SpinResult:', error)
            }
          })
        })
      },
      onError: (error) => {
        console.error('Shred error:', error)
      },
    })

    return () => unwatch()
  }, [])

  // Load session key from localStorage
  useEffect(() => {
    if (!address) return
    const pk = localStorage.getItem(storageKey(address))
    if (pk) {
      setSessionPrivateKey(pk)
      setSessionPublicKey(PublicKey.toHex(P256.getPublicKey({ privateKey: pk as `0x${string}` }), { includePrefix: false }))
    }
  }, [address])

  // Refetch permissions when connected
  useEffect(() => {
    if (isConnected && connector) {
      refetchPermissions()
    }
  }, [isConnected, connector, refetchPermissions])

  // Create session key
  const createSession = async () => {
    const privateKey = P256.randomPrivateKey()
    const publicKey = PublicKey.toHex(P256.getPublicKey({ privateKey }), { includePrefix: false })

    // Grant on-chain permissions for spin() and mintInitial() functions
    await grantPermissions.mutateAsync({
      connector,
      key: { publicKey, type: "p256" },
      expiry: Math.floor(Date.now() / 1000) + (86400 * 7), // 7 days
      feeToken: null,
      permissions: {
        calls: [
          { to: SLOT_MACHINE_ADDRESS, signature: "0xf0acd7d5" }, // spin() function signature
          { to: RCT_TOKEN_ADDRESS, signature: "0x0d16e21a" }, // mintInitial() function signature
          { to: RCT_TOKEN_ADDRESS, signature: "0xde5f72fd" }, // faucet() function signature
        ],
        spend: [
          { token: RCT_TOKEN_ADDRESS, limit: parseEther("10000"), period: "hour" }, // 10k RCT per hour
        ],
      },
    })

    localStorage.setItem(storageKey(address!), privateKey)
    setSessionPrivateKey(privateKey)
    setSessionPublicKey(publicKey)
    refetchPermissions()
  }

  // Revoke session key
  const revokeSession = async () => {
    if (!activePermission) return
    await revokePermissions.mutateAsync({ connector, id: activePermission.id })
    localStorage.removeItem(storageKey(address!))
    setSessionPrivateKey(null)
    setSessionPublicKey(null)
    refetchPermissions()
  }

  // Send transaction with session key
  const sendWithSessionKey = useCallback(async (calls: { to: string; data: string }[]) => {
    const privateKey = sessionPrivateKey! as `0x${string}`
    const publicKey = sessionPublicKey!
    const provider = (await connector!.getProvider()) as any

    const { digest, capabilities, ...request } = await provider.request({
      method: "wallet_prepareCalls",
      params: [{
        calls,
        chainId: Hex.fromNumber(chainId),
        from: address,
        atomicRequired: true,
        key: { publicKey, type: "p256" },
      }],
    })

    const signature = Signature.toHex(
      P256.sign({ payload: digest as `0x${string}`, privateKey })
    )

    const result = await provider.request({
      method: "wallet_sendPreparedCalls",
      params: [{ ...request, ...(capabilities ? { capabilities } : {}), signature }],
    })

    const id = Array.isArray(result) ? result[0].id : result.id
    const status = await provider.request({
      method: "wallet_getCallsStatus",
      params: [id],
    })

    if (status.status !== 200) {
      throw new Error(`Call failed: status ${status.status}`)
    }

    return status.receipts[0].transactionHash
  }, [address, chainId, connector, sessionPrivateKey, sessionPublicKey])

  const handleSpin = async (): Promise<[number, number, number]> => {
    if (!hasSession) throw new Error("No session key")

    // Send the spin request (watcher is already running from useEffect)
    const hash = await sendWithSessionKey([{
      to: SLOT_MACHINE_ADDRESS,
      data: encodeFunctionData({ abi: SLOT_MACHINE_ABI, functionName: "spin", args: [] }),
    }])

    console.log('Spin transaction:', hash)

    // Wait for tx receipt to get requestId
    const receipt = await shredClient.waitForTransactionReceipt({ hash: hash as `0x${string}` })

    // Find SpinRequested event
    const requestedLog = receipt.logs.find(log =>
      log.address.toLowerCase() === SLOT_MACHINE_ADDRESS.toLowerCase() &&
      log.topics[0] === '0x616d9204a230e2286a32eb3295c697372bd4cc093a7de2ef2455df4bffbc97c9' // SpinRequested
    )

    if (!requestedLog) throw new Error('SpinRequested event not found')

    const requestedEvent = decodeEventLog({
      abi: SLOT_MACHINE_ABI,
      data: requestedLog.data,
      topics: requestedLog.topics,
    })

    const myRequestId = requestedEvent.args.requestId.toString()
    console.log('📍 My requestId:', myRequestId)

    // Check if result already in cache
    if (resultsCache.has(myRequestId)) {
      console.log('✅ Result already in cache!')
      return resultsCache.get(myRequestId)!.result
    }

    // Wait for result to arrive
    const spinData = await new Promise<{ result: [number, number, number], payout: bigint }>((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error('Timeout'))
      }, 10000)

      const checkInterval = setInterval(() => {
        if (resultsCache.has(myRequestId!)) {
          console.log('✅ Result arrived!')
          clearTimeout(timeout)
          clearInterval(checkInterval)
          resolve(resultsCache.get(myRequestId!)!)
        }
      }, 100) // Check every 100ms
    })

    return spinData.result
  }

  const handleResult = (result: [number, number, number], isWin: boolean, payout: number) => {
    if (isWin) {
      setWins(prev => prev + 1)
    } else {
      setLosses(prev => prev + 1)
    }
    // Refetch RCT balance after spin
    refetchRCT()
  }

  // Claim RCT tokens via session key
  const claimRCT = async () => {
    if (!hasSession) throw new Error("No session key")

    try {
      setIsClaimingRCT(true)
      const hash = await sendWithSessionKey([{
        to: RCT_TOKEN_ADDRESS,
        data: encodeFunctionData({ abi: RCT_ABI, functionName: "mintInitial", args: [] }),
      }])

      console.log('Claim RCT transaction:', hash)

      // Wait a bit then refetch
      await new Promise(resolve => setTimeout(resolve, 1000))
      refetchRCT()
      refetchHasMinted()
    } finally {
      setIsClaimingRCT(false)
    }
  }

  // Faucet for broke users
  const useFaucet = async () => {
    if (!hasSession) throw new Error("No session key")

    try {
      setIsClaimingRCT(true)
      const hash = await sendWithSessionKey([{
        to: RCT_TOKEN_ADDRESS,
        data: encodeFunctionData({ abi: RCT_ABI, functionName: "faucet", args: [] }),
      }])

      console.log('Faucet transaction:', hash)

      // Wait a bit then refetch
      await new Promise(resolve => setTimeout(resolve, 1000))
      refetchRCT()
    } finally {
      setIsClaimingRCT(false)
    }
  }

  const handleCopyAddress = useCallback(() => {
    if (!address) return
    navigator.clipboard.writeText(address)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }, [address])

  if (!mounted) return null

  const totalGames = wins + losses
  const winRate = totalGames > 0 ? ((wins / totalGames) * 100).toFixed(1) : '0.0'

  return (
    <main className="min-h-screen bg-zinc-50 dark:bg-black">
      {/* Header */}
      <header className="border-b border-zinc-200 dark:border-zinc-800">
        <div className="max-w-7xl mx-auto px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-linear-to-br from-[#4ade80]/20 to-[#22c55e]/10 border border-[#4ade80]/20 flex items-center justify-center">
              <span className="text-xl">🎰</span>
            </div>
            <div>
              <div className="font-bold text-zinc-900 dark:text-zinc-50">RISE Slots</div>
              <div className="text-xs text-zinc-500">Instant VRF Casino</div>
            </div>
          </div>

          <div className="flex items-center gap-4">
            {isConnected ? (
              <>
                {/* Wallet Info */}
                <button
                  onClick={handleCopyAddress}
                  className="bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl px-4 py-2 hover:bg-zinc-200 dark:hover:bg-zinc-800 transition-colors group"
                >
                  <div className="flex items-center gap-2">
                    <div className="font-mono text-sm text-zinc-900 dark:text-zinc-200">
                      {address?.slice(0, 6)}...{address?.slice(-4)}
                    </div>
                    {copied ? (
                      <svg className="w-4 h-4 text-[#4ade80]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                      </svg>
                    ) : (
                      <svg className="w-4 h-4 text-zinc-400 group-hover:text-zinc-600 dark:group-hover:text-zinc-300" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                      </svg>
                    )}
                  </div>
                </button>

                {/* Session Key Status */}
                {hasSession && (
                  <div className="bg-[#4ade80]/10 border border-[#4ade80]/30 rounded-xl px-4 py-2">
                    <div className="text-xs text-[#4ade80] mb-0.5">Session Active</div>
                    <button
                      onClick={revokeSession}
                      disabled={revokePermissions.isPending}
                      className="text-xs text-zinc-600 dark:text-zinc-400 hover:text-red-500 transition-colors disabled:opacity-50"
                    >
                      {revokePermissions.isPending ? 'Revoking...' : 'Revoke'}
                    </button>
                  </div>
                )}

                {/* Disconnect */}
                <button
                  onClick={() => disconnect()}
                  className="px-4 py-2 rounded-xl border border-zinc-300 dark:border-zinc-700 text-sm font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                >
                  Disconnect
                </button>
              </>
            ) : (
              <button
                onClick={() => mutate({ connector: connectors[0] })}
                className="px-4 py-2 rounded-xl bg-[#4ade80] hover:bg-[#22c55e] text-sm font-medium text-black transition-colors"
              >
                Connect Wallet
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <div className="max-w-7xl mx-auto px-6 py-12">
        <div className="grid lg:grid-cols-[1fr_300px] gap-8">
          {/* Slot Machine */}
          <div>
            <SlotMachine
              onSpin={handleSpin}
              onResult={handleResult}
              balance={balance&&formatEther(balance?.value)}
              rctBalance={rctBalance ? formatEther(rctBalance) : '0'}
              hasMinted={hasMinted as boolean}
              onClaimRCT={hasSession && !hasMinted ? claimRCT : undefined}
              onFaucet={hasSession && hasMinted && rctBalance === 0n ? useFaucet : undefined}
              isClaimingRCT={isClaimingRCT}
              isConnected={isConnected}
              onCreateSession={!hasSession && isConnected ? createSession : undefined}
              isCreatingSession={grantPermissions.isPending}
            />

            {/* How to Play */}
            <div className="mt-8 bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-6">
              <h3 className="font-bold text-lg text-zinc-900 dark:text-zinc-50 mb-4">How to Play</h3>
              <div className="space-y-3 text-sm text-zinc-600 dark:text-zinc-400">
                <div className="flex gap-3">
                  <div className="shrink-0 w-6 h-6 rounded-full bg-[#4ade80]/10 border border-[#4ade80]/30 flex items-center justify-center text-[#4ade80] font-bold text-xs">1</div>
                  <div>Claim <span className="font-semibold text-zinc-900 dark:text-zinc-200">1000 RCT</span> tokens (one-time, auto-approves contract)</div>
                </div>
                <div className="flex gap-3">
                  <div className="shrink-0 w-6 h-6 rounded-full bg-[#4ade80]/10 border border-[#4ade80]/30 flex items-center justify-center text-[#4ade80] font-bold text-xs">2</div>
                  <div>Create a <span className="font-semibold text-zinc-900 dark:text-zinc-200">Session Key</span> for popup-free spins (7 days)</div>
                </div>
                <div className="flex gap-3">
                  <div className="shrink-0 w-6 h-6 rounded-full bg-[#4ade80]/10 border border-[#4ade80]/30 flex items-center justify-center text-[#4ade80] font-bold text-xs">3</div>
                  <div>Click <span className="font-semibold text-zinc-900 dark:text-zinc-200">SPIN</span> (costs 10 RCT per spin)</div>
                </div>
                <div className="flex gap-3">
                  <div className="shrink-0 w-6 h-6 rounded-full bg-[#4ade80]/10 border border-[#4ade80]/30 flex items-center justify-center text-[#4ade80] font-bold text-xs">4</div>
                  <div>Match 3 symbols to win 15-500 RCT! Results in 3-5ms via RISE VRF</div>
                </div>
              </div>
            </div>
          </div>

          {/* Sidebar Stats */}
          <div className="space-y-4">
            {/* Game Stats */}
            <div className="bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-6">
              <h3 className="font-bold text-sm text-zinc-500 mb-4">GAME STATS</h3>
              <div className="space-y-4">
                <div>
                  <div className="flex justify-between items-center mb-1">
                    <span className="text-sm text-zinc-600 dark:text-zinc-400">Total Spins</span>
                    <span className="text-2xl font-bold text-zinc-900 dark:text-zinc-50">{totalGames}</span>
                  </div>
                </div>
                <div>
                  <div className="flex justify-between items-center mb-1">
                    <span className="text-sm text-zinc-600 dark:text-zinc-400">Wins</span>
                    <span className="text-xl font-bold text-[#4ade80]">{wins}</span>
                  </div>
                </div>
                <div>
                  <div className="flex justify-between items-center mb-1">
                    <span className="text-sm text-zinc-600 dark:text-zinc-400">Losses</span>
                    <span className="text-xl font-bold text-zinc-400">{losses}</span>
                  </div>
                </div>
                <div className="pt-3 border-t border-zinc-200 dark:border-zinc-800">
                  <div className="flex justify-between items-center">
                    <span className="text-sm text-zinc-600 dark:text-zinc-400">Win Rate</span>
                    <span className="text-2xl font-bold text-[#4ade80]">{winRate}%</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Paytable */}
            <div className="bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-6">
              <h3 className="font-bold text-sm text-zinc-500 mb-4">PAYTABLE</h3>
              <div className="space-y-2 text-sm">
                {[
                  { symbol: '9️⃣', payout: '500 RCT', chance: '0.1%' },
                  { symbol: '💎', payout: '100 RCT', chance: '0.8%' },
                  { symbol: '🍋', payout: '30 RCT', chance: '2.7%' },
                  { symbol: '🍒', payout: '15 RCT', chance: '6.4%' },
                ].map(({ symbol, payout, chance }, idx) => (
                  <div key={idx} className="flex justify-between items-center py-2 border-b border-zinc-200 dark:border-zinc-800 last:border-0">
                    <div className="flex items-center gap-2">
                      <span className="text-2xl">{symbol}</span>
                      <span className="text-2xl opacity-40">{symbol}</span>
                      <span className="text-2xl opacity-40">{symbol}</span>
                    </div>
                    <div className="text-right">
                      <div className="font-bold text-[#4ade80]">{payout}</div>
                      <div className="text-xs text-zinc-500">{chance}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* VRF Info */}
            <div className="bg-gradient-to-br from-[#4ade80]/10 to-[#22c55e]/5 border border-[#4ade80]/20 rounded-2xl p-6">
              <div className="flex items-start gap-3 mb-3">
                <div className="w-8 h-8 rounded-lg bg-[#4ade80]/20 flex items-center justify-center flex-shrink-0">
                  <span className="text-lg">⚡</span>
                </div>
                <div>
                  <div className="font-bold text-sm text-zinc-900 dark:text-zinc-50 mb-1">RISE VRF</div>
                  <div className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                    Every spin uses RISE's Verifiable Random Function for provably fair results in just 3-5 milliseconds.
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </main>
  )
}
