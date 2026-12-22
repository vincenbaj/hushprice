// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {TestFhevm} from "@fhevm/forge/TestFhevm.sol";

/// Not a real test. web/practice.sh runs it to put Zama's simulator on the
/// pretend blockchain, so the website can be tried without a wallet.
contract SetUpPracticeChain is TestFhevm {
    function test_InstallZamaSimulator() public {
        vm.skip(!vm.envOr("PRACTICE_SETUP", false));
        fhevm.createSelectFork(getFhevmChain("anvil"));
    }
}
