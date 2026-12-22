#!/bin/bash
# Runs the website against a pretend blockchain on this computer.
# No wallet, no money, no internet. Everything resets when you stop it (Ctrl+C).
set -e
cd "$(dirname "$0")/.."
export PATH="$PATH:$HOME/.foundry/bin"

if nc -z 127.0.0.1 8545 2>/dev/null; then
  echo "Port 8545 is already in use. Stop the other practice session first."
  exit 1
fi

echo "1/3 Starting a pretend blockchain..."
anvil --silent --block-time 1 &
ANVIL_PID=$!
trap 'kill $ANVIL_PID 2>/dev/null' EXIT
until nc -z 127.0.0.1 8545 2>/dev/null; do
  kill -0 $ANVIL_PID 2>/dev/null || { echo "The pretend blockchain did not start."; exit 1; }
  sleep 0.2
done

echo "2/3 Installing Zama's simulator and your contract..."
PRACTICE_SETUP=true forge test --match-contract SetUpPracticeChain >/dev/null
# The simulator calls Foundry's test helpers to pause gas counting. They don't exist
# on this chain, so put an empty contract at their address that accepts any call.
cast rpc --rpc-url http://127.0.0.1:8545 \
  anvil_setCode 0x7109709ECfa91a80626fF3989D68f67F5b1DD12D 0x00 >/dev/null
# Put a contract on the pretend blockchain and print its address.
create() {
  forge create "$1" --rpc-url http://127.0.0.1:8545 --unlocked --broadcast \
    --from 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266 "${@:2}" | awk '/Deployed to/ { print $3 }'
}
DOLLAR=$(create test/practice/TestDollars.sol:TestDollar)
CONFIDENTIAL=$(create test/practice/TestDollars.sol:ConfidentialTestDollar --constructor-args "$DOLLAR")
VITE_CONTRACT_ADDRESS=$(create src/PriceMatch.sol:PriceMatch --constructor-args "$CONFIDENTIAL")
export VITE_CONTRACT_ADDRESS
echo "Contract: $VITE_CONTRACT_ADDRESS"

echo "3/3 Starting the website..."
cd web
npx vite --mode practice --port 5173 --strictPort
