"use client"

import { useState, useEffect } from 'react'
import { useConnection, useWriteContract } from 'wagmi'
import { createPublicClient, webSocket, decodeEventLog } from 'viem'
import { riseTestnet } from 'viem/chains'
import { shredActions } from 'shreds/viem'

const VRF_TEST_ADDRESS = "0x7260C77e6B068826fca54904Eb46492aCa8504B6"
const VRF_TEST_ABI = [
  {
    "type": "function",
    "name": "requestThreeNumbers",
    "inputs": [],
    "outputs": [{"type": "uint256"}],
    "stateMutability": "nonpayable"
  },
  {
    "type": "event",
    "name": "RandomRequested",
    "inputs": [
      {"name": "requestId", "type": "uint256", "indexed": true},
      {"name": "requester", "type": "address", "indexed": true}
    ]
  },
  {
    "type": "event",
    "name": "RandomReceived",
    "inputs": [
      {"name": "requestId", "type": "uint256", "indexed": true},
      {"name": "numbers", "type": "uint256[3]", "indexed": false}
    ]
  }
] as const

const shredClient = createPublicClient({
  chain: riseTestnet,
  transport: webSocket('wss://testnet.riselabs.xyz/ws'),
}).extend(shredActions)

export default function TestPage() {
  const { address } = useConnection()
  const { writeContractAsync } = useWriteContract()
  const [status, setStatus] = useState<string>('idle')
  const [result, setResult] = useState<number[] | null>(null)
  const [mounted, setMounted] = useState(false)

  useEffect(() => setMounted(true), [])

  const testVRF = async () => {
    if (!address) return

    try {
      setStatus('Setting up event listener...')
      setResult(null)

      // Cache to store ALL VRF results as they come in
      const resultsCache = new Map<string, number[]>()

      // Start watching BEFORE sending request
      const unwatch = shredClient.watchShreds({
        includeStateChanges: false,
        onShred: (shred) => {
          shred.transactions.forEach((tx) => {
            const randomReceivedLogs = tx.logs.filter(
              (log) =>
                log.address.toLowerCase() === VRF_TEST_ADDRESS.toLowerCase() &&
                log.topics[0] === '0x0546aaecb241ef8fc25873d04cdc9494176065143fc57f282272d1b83b77637f'
            )

            randomReceivedLogs.forEach((log) => {
              try {
                const decoded = decodeEventLog({
                  abi: VRF_TEST_ABI,
                  data: log.data,
                  topics: log.topics,
                })

                if (decoded.eventName === 'RandomReceived') {
                  const eventRequestId = decoded.args.requestId.toString()
                  const nums = decoded.args.numbers.map(n => Number(n))

                  console.log('📦 Cached result for requestId:', eventRequestId, 'numbers:', nums)
                  resultsCache.set(eventRequestId, nums)
                }
              } catch (error) {
                console.error('Error decoding RandomReceived:', error)
              }
            })
          })
        },
        onError: (error) => {
          console.error('Shred error:', error)
        },
      })

      // Now send the request AFTER watch is set up
      setStatus('Requesting random numbers...')
      const hash = await writeContractAsync({
        address: VRF_TEST_ADDRESS as `0x${string}`,
        abi: VRF_TEST_ABI,
        functionName: 'requestThreeNumbers',
      })

      setStatus(`Request sent: ${hash}, waiting for VRF...`)
      console.log('Request tx:', hash)

      // Wait for tx receipt to get requestId
      const receipt = await shredClient.waitForTransactionReceipt({ hash })

      // Find RandomRequested event
      const requestedLog = receipt.logs.find(log =>
        log.address.toLowerCase() === VRF_TEST_ADDRESS.toLowerCase() &&
        log.topics[0] === '0xcd4a2eb17c38ad25b7c647235e9d74821d3613b50c9ec8907609b5728bc674b0' // RandomRequested
      )

      if (!requestedLog) throw new Error('RandomRequested event not found')

      const requestedEvent = decodeEventLog({
        abi: VRF_TEST_ABI,
        data: requestedLog.data,
        topics: requestedLog.topics,
      })

      const myRequestId = requestedEvent.args.requestId.toString()
      console.log('📍 My requestId:', myRequestId)

      // Check if result already in cache
      if (resultsCache.has(myRequestId)) {
        console.log('✅ Result already in cache!')
        const numbers = resultsCache.get(myRequestId)!
        unwatch()
        setResult(numbers)
        setStatus('Success!')
        console.log('VRF Result:', numbers)
        return
      }

      // Wait for result to arrive
      setStatus(`Waiting for VRF (requestId: ${myRequestId})...`)
      const numbers = await new Promise<number[]>((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('Timeout')), 10000)

        const checkInterval = setInterval(() => {
          if (resultsCache.has(myRequestId)) {
            console.log('✅ Result arrived!')
            clearTimeout(timeout)
            clearInterval(checkInterval)
            unwatch()
            resolve(resultsCache.get(myRequestId)!)
          }
        }, 100) // Check every 100ms
      })

      setResult(numbers)
      setStatus('Success!')
      console.log('VRF Result:', numbers)
    } catch (error) {
      console.error('Test failed:', error)
      setStatus(`Error: ${error instanceof Error ? error.message : 'Unknown error'}`)
    }
  }

  if (!mounted) return null

  return (
    <div className="min-h-screen bg-black flex items-center justify-center p-8">
      <div className="max-w-md w-full space-y-6">
        <h1 className="text-3xl font-bold text-white text-center">VRF Test</h1>

        <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-6 space-y-4">
          <div className="text-zinc-400 text-sm">Status:</div>
          <div className="text-white font-mono text-sm break-all">{status}</div>
        </div>

        {result && (
          <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-6 space-y-4">
            <div className="text-zinc-400 text-sm">Random Numbers:</div>
            <div className="text-white text-4xl font-bold flex gap-4 justify-center">
              {result.map((num, i) => (
                <div key={i} className="bg-[#4ade80] text-black w-16 h-16 rounded-lg flex items-center justify-center">
                  {num}
                </div>
              ))}
            </div>
          </div>
        )}

        <button
          onClick={testVRF}
          disabled={!address || status.includes('Requesting')}
          className="w-full h-14 rounded-xl bg-[#4ade80] hover:bg-[#22c55e] text-black font-bold disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
        >
          {address ? 'Request Random Numbers' : 'Connect Wallet'}
        </button>
      </div>
    </div>
  )
}
