// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {IConfidentialToken, PriceMatch} from "../src/PriceMatch.sol";

/// Puts PriceMatch on BNB testnet. One contract serves everyone's deals.
contract Deploy is Script {
    /// Zama's encrypted test dollar on BNB testnet, "cUSDCMock". It is listed in
    /// Zama's official registry, 0x84c5B9669b1BA109D31096c64AFEF1473Ac4Db43.
    address internal constant TEST_DOLLAR = 0xbD875FBC6048461f703691793049Da082CeF9e78;

    function run() external returns (PriceMatch priceMatch) {
        // Safety check: refuse to run on any network except BNB testnet.
        require(block.chainid == 97, "This script is for BNB testnet only");

        vm.startBroadcast(); // everything below is a real transaction
        priceMatch = new PriceMatch(IConfidentialToken(TEST_DOLLAR));
        vm.stopBroadcast();

        console.log("Contract:", address(priceMatch));
    }
}
