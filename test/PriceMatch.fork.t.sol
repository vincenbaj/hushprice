// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {euint64, externalEuint64} from "encrypted-types/EncryptedTypes.sol";
import {TestFhevm} from "@fhevm/forge/TestFhevm.sol";
import {IConfidentialToken, PriceMatch} from "../src/PriceMatch.sol";

interface ITestDollar {
    function mint(address to, uint256 amount) external;
    function approve(address spender, uint256 amount) external returns (bool);
}

interface IConfidentialDollar {
    function underlying() external view returns (address);
    function wrap(address to, uint256 amount) external;
    function confidentialBalanceOf(address owner) external view returns (euint64);
    function confidentialTransferAndCall(address to, externalEuint64 amount, bytes calldata proof, bytes calldata data)
        external
        returns (euint64);
}

/// Plays one paid deal on a temporary copy of BNB testnet, with Zama's real
/// cUSDCMock dollar. Decryption is still simulated. Sends nothing.
contract PriceMatchForkTest is TestFhevm {
    IConfidentialDollar internal constant DOLLAR = IConfidentialDollar(0xbD875FBC6048461f703691793049Da082CeF9e78);

    function test_PaidDealWithTheRealTestDollar() public {
        // Slow and needs internet, so it only runs when asked: FORK_TEST=true forge test
        vm.skip(!vm.envOr("FORK_TEST", false));

        fhevm.createSelectFork(getFhevmChain("bnb_smart_chain_testnet"));
        assertEq(block.chainid, 97);
        forkUnknownDefaultEuint64(0); // numbers encrypted by others can't be simulated

        PriceMatch app = new PriceMatch(IConfidentialToken(address(DOLLAR)));
        address client = makeAddr("client");
        address freelancer = makeAddr("freelancer");

        // The client gets 5,000 test dollars and encrypts them.
        ITestDollar dollar = ITestDollar(DOLLAR.underlying());
        vm.startPrank(client);
        dollar.mint(client, 5_000e6);
        dollar.approve(address(DOLLAR), 5_000e6);
        DOLLAR.wrap(client, 5_000e6);
        vm.stopPrank();
        assertEq(plaintextOf(DOLLAR.confidentialBalanceOf(client)), 5_000e6);

        (externalEuint64 budget, bytes memory proof) = encryptUint64(1_000e6, address(DOLLAR), client);
        vm.prank(client);
        DOLLAR.confidentialTransferAndCall(
            address(app), budget, proof, abi.encode(freelancer, "Logo design", uint16(14))
        );

        externalEuint64 ask;
        (ask, proof) = encryptUint64(800e6, address(app), freelancer);
        vm.prank(freelancer);
        app.answer(0, ask, proof);
        assertEq(decrypt(app.getDeal(0).price, address(app), "client"), 800e6);
        assertEq(plaintextOf(DOLLAR.confidentialBalanceOf(client)), 4_200e6);

        vm.prank(client);
        app.pay(0);
        assertEq(plaintextOf(DOLLAR.confidentialBalanceOf(freelancer)), 800e6);
        assertEq(plaintextOf(DOLLAR.confidentialBalanceOf(address(app))), 0);
    }
}
