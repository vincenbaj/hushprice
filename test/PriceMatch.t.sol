// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {euint64, externalEuint64} from "encrypted-types/EncryptedTypes.sol";
import {TestFhevm} from "@fhevm/forge/TestFhevm.sol";
import {ICleartextErrors} from "@fhevm/forge/ICleartextErrors.sol";
import {IInputVerifier} from "@fhevm/forge/interfaces/IInputVerifier.sol";
import {IConfidentialToken, PriceMatch} from "../src/PriceMatch.sol";
import {ConfidentialTestDollar, TestDollar} from "./practice/TestDollars.sol";

contract PriceMatchTest is TestFhevm {
    PriceMatch internal app;
    TestDollar internal dollar;
    ConfidentialTestDollar internal token;

    address internal client = makeAddr("client");
    address internal freelancer = makeAddr("freelancer");
    address internal stranger = makeAddr("stranger");

    uint64 internal constant WALLET = 5_000; // what the client starts with

    function setUp() public override {
        super.setUp(); // starts Zama's local test system
        dollar = new TestDollar();
        token = new ConfidentialTestDollar(dollar);
        app = new PriceMatch(IConfidentialToken(address(token)));

        dollar.mint(client, WALLET);
        vm.startPrank(client);
        dollar.approve(address(token), WALLET);
        token.wrap(client, WALLET);
        vm.stopPrank();
    }

    // --- Helpers ---

    function openDeal(uint64 budget) internal returns (uint256 id) {
        openWith(budget, abi.encode(freelancer, "Logo design", uint16(14)), "");
        uint256[] memory ids = app.dealsOf(client);
        return ids[ids.length - 1];
    }

    function openWith(uint64 budget, bytes memory data, bytes memory expectedError) internal {
        (externalEuint64 encrypted, bytes memory proof) = encryptUint64(budget, address(token), client);
        vm.prank(client);
        if (expectedError.length > 0) vm.expectRevert(expectedError);
        token.confidentialTransferAndCall(address(app), encrypted, proof, data);
    }

    function answerDeal(uint256 id, uint64 ask) internal {
        (externalEuint64 encrypted, bytes memory proof) = encryptUint64(ask, address(app), freelancer);
        vm.prank(freelancer);
        app.answer(id, encrypted, proof);
    }

    function matchedDeal() internal returns (uint256 id) {
        id = openDeal(1_000);
        answerDeal(id, 800);
    }

    function deliveredDeal() internal returns (uint256 id) {
        id = matchedDeal();
        vm.prank(freelancer);
        app.markDelivered(id);
    }

    // External, so that vm.expectRevert covers the whole decryption.
    function read(euint64 value, string memory reader) external returns (uint64) {
        return decrypt(value, address(app), reader);
    }

    function readPublicly(euint64 value) external returns (uint64) {
        return decryptPublic(value);
    }

    function balanceOf(address who) internal returns (uint64) {
        euint64 value = token.confidentialBalanceOf(who);
        return euint64.unwrap(value) == 0 ? 0 : plaintextOf(value); // tests may peek
    }

    /// Every dollar is somewhere, and we know where.
    function assertMoney(uint64 clientHas, uint64 freelancerHas, uint64 locked) internal {
        assertEq(balanceOf(client), clientHas, "client");
        assertEq(balanceOf(freelancer), freelancerHas, "freelancer");
        assertEq(balanceOf(address(app)), locked, "locked");
        assertEq(clientHas + freelancerHas + locked, WALLET, "total");
    }

    function assertRefused(address who, bytes memory call) internal {
        vm.prank(who);
        (bool ok, bytes memory reason) = address(app).call(call);
        assertFalse(ok);
        assertEq(bytes4(reason), PriceMatch.NotPossibleNow.selector);
    }

    function assertCannotRead(euint64 value, string memory reader) internal {
        assertNotEq(euint64.unwrap(value), bytes32(0)); // there really is a number here
        vm.expectPartialRevert(ICleartextErrors.CleartextErrorUserNotAuthorizedForDecrypt.selector);
        this.read(value, reader);
    }

    function assertNotPublic(euint64 value) internal {
        vm.expectPartialRevert(ICleartextErrors.CleartextErrorHandleNotAllowedForPublicDecryption.selector);
        this.readPublicly(value);
    }

    // --- The main story ---

    function test_Match_LocksThePriceAndReturnsTheRest() public {
        uint256 id = openDeal(1_000);
        assertMoney(4_000, 0, 1_000);
        answerDeal(id, 800);
        assertMoney(4_200, 0, 800);

        euint64 price = app.getDeal(id).price;
        assertEq(this.read(price, "client"), 800);
        assertEq(this.read(price, "freelancer"), 800);

        vm.prank(freelancer);
        app.markDelivered(id);
        vm.prank(client);
        app.pay(id);
        assertMoney(4_200, 800, 0);
        assertEq(uint8(app.getDeal(id).status), uint8(PriceMatch.Status.Paid));
    }

    function test_NoMatch_ReturnsEverything() public {
        uint256 id = openDeal(500);
        answerDeal(id, 800);
        assertMoney(5_000, 0, 0);
        assertEq(this.read(app.getDeal(id).price, "client"), 0);
        assertEq(this.read(app.getDeal(id).price, "freelancer"), 0);
    }

    function test_FakeBudgetNeverMatches() public {
        uint256 id = openDeal(WALLET + 1); // more than the client owns
        assertMoney(5_000, 0, 0);
        answerDeal(id, 1);
        assertEq(this.read(app.getDeal(id).price, "client"), 0);
    }

    function test_EqualNumbersMatch() public {
        uint256 id = openDeal(800);
        answerDeal(id, 800);
        assertMoney(4_200, 0, 800);
    }

    function test_OneTooMuchDoesNotMatch() public {
        uint256 id = openDeal(800);
        answerDeal(id, 801);
        assertMoney(5_000, 0, 0);
    }

    function test_ZeroCountsAsOneAndZeroBudgetNeverMatches() public {
        uint256 id = openDeal(10);
        answerDeal(id, 0);
        assertEq(this.read(app.getDeal(id).price, "client"), 1);
        id = openDeal(0);
        answerDeal(id, 0);
        assertEq(this.read(app.getDeal(id).price, "client"), 0);
    }

    function testFuzz_NoMoneyIsLostOrCreated(uint64 budget, uint64 ask, bool paid) public {
        budget = uint64(bound(budget, 0, WALLET + 500));
        ask = uint64(bound(ask, 0, WALLET + 500));
        uint256 id = openDeal(budget);
        answerDeal(id, ask);

        uint64 real = budget <= WALLET ? budget : 0;
        uint64 counted = ask == 0 ? 1 : ask;
        uint64 price = counted <= real ? counted : 0;
        assertMoney(WALLET - price, 0, price);

        vm.prank(paid ? client : freelancer);
        if (paid) app.pay(id);
        else app.giveBack(id);
        assertMoney(paid ? WALLET - price : WALLET, paid ? price : 0, 0);
    }

    // --- Privacy: who can read what ---

    function test_EachSideCanReadTheirOwnNumber() public {
        uint256 id = matchedDeal();
        assertEq(this.read(app.getDeal(id).budget, "client"), 1_000);
        assertEq(this.read(app.getDeal(id).ask, "freelancer"), 800);
    }

    function test_FreelancerNeverSeesTheBudget() public {
        uint256 id = openDeal(1_000);
        assertCannotRead(app.getDeal(id).budget, "freelancer");
        answerDeal(id, 800);
        assertCannotRead(app.getDeal(id).budget, "freelancer");
        vm.prank(client);
        app.pay(id); // not even after being paid
        assertCannotRead(app.getDeal(id).budget, "freelancer");
    }

    function test_ClientNeverSeesTheAskWithoutAMatch() public {
        uint256 id = openDeal(500);
        answerDeal(id, 800);
        assertCannotRead(app.getDeal(id).ask, "client");
    }

    function test_StrangerSeesNothing() public {
        uint256 id = matchedDeal();
        PriceMatch.Deal memory deal = app.getDeal(id);
        assertCannotRead(deal.budget, "stranger");
        assertCannotRead(deal.ask, "stranger");
        assertCannotRead(deal.price, "stranger"); // not even whether they matched
    }

    function test_NothingBecomesPublic() public {
        uint256 id = deliveredDeal();
        vm.prank(client);
        app.pay(id);
        PriceMatch.Deal memory deal = app.getDeal(id);
        assertNotPublic(deal.budget);
        assertNotPublic(deal.ask);
        assertNotPublic(deal.price);
    }

    function test_RevertWhen_SomeoneCopiesAnEncryptedNumber() public {
        uint256 id = openDeal(1_000);
        (externalEuint64 encrypted, bytes memory proof) = encryptUint64(800, address(app), stranger);
        vm.prank(freelancer); // sends the input the stranger made
        vm.expectPartialRevert(IInputVerifier.InvalidSigner.selector);
        app.answer(id, encrypted, proof);
    }

    // --- Who may move the money, and when ---

    function test_ClientCanCancelBeforeAnAnswer() public {
        uint256 id = openDeal(1_000);
        vm.prank(client);
        app.cancel(id);
        assertMoney(5_000, 0, 0);
        assertRefused(client, abi.encodeCall(app.cancel, (id))); // only once
        assertRefused(client, abi.encodeCall(app.pay, (id)));
        assertRefused(freelancer, abi.encodeCall(app.giveBack, (id)));
    }

    function test_ClientCannotCancelAfterAnAnswer() public {
        uint256 id = matchedDeal();
        assertRefused(client, abi.encodeCall(app.cancel, (id)));
    }

    function test_ClientCanPayEarly() public {
        uint256 id = matchedDeal();
        vm.prank(client);
        app.pay(id);
        assertMoney(4_200, 800, 0);
    }

    function test_FreelancerCanGiveTheMoneyBack() public {
        uint256 id = deliveredDeal();
        vm.prank(freelancer);
        app.giveBack(id);
        assertMoney(5_000, 0, 0);
    }

    function test_ClientGetsMoneyBackOnlyIfDeliveryIsLate() public {
        uint256 id = matchedDeal();
        vm.warp(app.getDeal(id).deadline); // the last moment of day 14
        assertRefused(client, abi.encodeCall(app.giveBack, (id)));
        vm.warp(block.timestamp + 1);
        vm.prank(client);
        app.giveBack(id);
        assertMoney(5_000, 0, 0);
    }

    function test_ClientCannotTakeMoneyBackAfterDelivery() public {
        uint256 id = deliveredDeal();
        vm.warp(block.timestamp + 365 days);
        assertRefused(client, abi.encodeCall(app.giveBack, (id)));
    }

    function test_FreelancerCollectsOnlyIfTheClientStaysSilent() public {
        uint256 id = matchedDeal();
        assertRefused(freelancer, abi.encodeCall(app.pay, (id))); // before delivering
        vm.prank(freelancer);
        app.markDelivered(id);
        vm.warp(app.getDeal(id).deadline); // the last moment of day 7
        assertRefused(freelancer, abi.encodeCall(app.pay, (id)));
        vm.warp(block.timestamp + 1);
        assertRefused(client, abi.encodeCall(app.dispute, (id))); // too late to object
        vm.prank(freelancer);
        app.pay(id);
        assertMoney(4_200, 800, 0);
    }

    function test_ClientGetsMoneyBackIfTheFreelancerIgnoresAProblem() public {
        uint256 id = deliveredDeal();
        vm.warp(block.timestamp + 5 days);
        vm.prank(client);
        app.dispute(id);

        vm.warp(block.timestamp + 7 days); // counted from the report, not the delivery
        assertRefused(client, abi.encodeCall(app.giveBack, (id)));
        vm.warp(block.timestamp + 1);
        assertRefused(freelancer, abi.encodeCall(app.contest, (id))); // too late to disagree
        assertRefused(freelancer, abi.encodeCall(app.pay, (id)));
        vm.prank(client);
        app.giveBack(id);
        assertMoney(5_000, 0, 0);
    }

    function test_AfterAReportTheTwoCanSettleAtOnce() public {
        uint256 id = deliveredDeal();
        vm.prank(client);
        app.dispute(id);
        assertSettlesOnlyByGivingIn(id);
    }

    function test_DisagreeingKeepsTheMoneyLocked() public {
        uint256 id = deliveredDeal();
        vm.prank(client);
        app.dispute(id);
        vm.warp(block.timestamp + 7 days); // the last moment
        vm.prank(freelancer);
        app.contest(id);
        assertEq(uint8(app.getDeal(id).status), uint8(PriceMatch.Status.Contested));

        vm.warp(block.timestamp + 365 days);
        assertMoney(4_200, 0, 800);
        assertSettlesOnlyByGivingIn(id);
    }

    function assertSettlesOnlyByGivingIn(uint256 id) internal {
        assertRefused(freelancer, abi.encodeCall(app.pay, (id))); // can't just take it
        assertRefused(client, abi.encodeCall(app.giveBack, (id))); // neither can the client

        uint256 snapshot = fhevm.snapshotState();
        vm.prank(client);
        app.pay(id); // either the client gives in...
        assertMoney(4_200, 800, 0);
        fhevm.revertToState(snapshot);
        vm.prank(freelancer);
        app.giveBack(id); // ...or the freelancer does
        assertMoney(5_000, 0, 0);
    }

    function test_DisagreeingNeedsAReportedProblem() public {
        uint256 id = matchedDeal();
        assertRefused(freelancer, abi.encodeCall(app.contest, (id)));
        vm.prank(freelancer);
        app.markDelivered(id);
        assertRefused(freelancer, abi.encodeCall(app.contest, (id)));
        vm.prank(client);
        app.dispute(id);
        vm.prank(client);
        vm.expectRevert(PriceMatch.OnlyInvitedFreelancer.selector);
        app.contest(id);
        vm.prank(freelancer);
        app.contest(id);
        assertRefused(freelancer, abi.encodeCall(app.contest, (id)));
        assertRefused(client, abi.encodeCall(app.dispute, (id))); // no restarting the clock
    }

    function test_MoneyLeavesOnlyOnce() public {
        uint256 first = matchedDeal();
        matchedDeal(); // a second deal's money is in the contract too
        vm.prank(client);
        app.pay(first);
        assertRefused(client, abi.encodeCall(app.pay, (first)));
        assertRefused(freelancer, abi.encodeCall(app.giveBack, (first)));
        assertRefused(freelancer, abi.encodeCall(app.markDelivered, (first)));
        assertMoney(3_400, 800, 800);
    }

    function test_StrangerCanDoNothing() public {
        uint256 id = matchedDeal();
        assertRefused(stranger, abi.encodeCall(app.pay, (id)));
        assertRefused(stranger, abi.encodeCall(app.giveBack, (id)));
        vm.warp(block.timestamp + 365 days); // not even when time is up
        assertRefused(stranger, abi.encodeCall(app.giveBack, (id)));

        vm.startPrank(stranger);
        vm.expectRevert(PriceMatch.OnlyInvitedFreelancer.selector);
        app.markDelivered(id);
        vm.expectRevert(PriceMatch.OnlyClient.selector);
        app.cancel(id);
        vm.expectRevert(PriceMatch.OnlyClient.selector);
        app.dispute(id);
        vm.expectRevert(PriceMatch.OnlyInvitedFreelancer.selector);
        app.contest(id);
    }

    // --- Other rules ---

    function test_RevertWhen_AnsweringTwice() public {
        uint256 id = openDeal(1_000);
        answerDeal(id, 1_200);
        (externalEuint64 encrypted, bytes memory proof) = encryptUint64(1_100, address(app), freelancer);
        assertRefused(freelancer, abi.encodeCall(app.answer, (id, encrypted, proof)));
    }

    function test_RevertWhen_StrangerAnswers() public {
        uint256 id = openDeal(1_000);
        (externalEuint64 encrypted, bytes memory proof) = encryptUint64(800, address(app), stranger);
        vm.prank(stranger);
        vm.expectRevert(PriceMatch.OnlyInvitedFreelancer.selector);
        app.answer(id, encrypted, proof);
    }

    function test_RevertWhen_SomeoneFakesAPayment() public {
        vm.prank(stranger); // not the token
        vm.expectRevert(PriceMatch.OnlyToken.selector);
        app.onConfidentialTransferReceived(
            client, client, euint64.wrap(bytes32(uint256(1))), abi.encode(freelancer, "Fake", uint16(14))
        );
    }

    function test_RevertWhen_DetailsAreWrong() public {
        bytes memory badFreelancer = abi.encodePacked(PriceMatch.BadFreelancer.selector);
        bytes memory badTitle = abi.encodePacked(PriceMatch.BadTitle.selector);
        bytes memory badDays = abi.encodePacked(PriceMatch.BadWorkDays.selector);
        openWith(1_000, abi.encode(client, "Logo", uint16(14)), badFreelancer);
        openWith(1_000, abi.encode(address(0), "Logo", uint16(14)), badFreelancer);
        openWith(1_000, abi.encode(freelancer, "", uint16(14)), badTitle);
        openWith(1_000, abi.encode(freelancer, string(new bytes(81)), uint16(14)), badTitle);
        openWith(1_000, abi.encode(freelancer, "Logo", uint16(0)), badDays);
        openWith(1_000, abi.encode(freelancer, "Logo", uint16(366)), badDays);
        assertMoney(5_000, 0, 0); // a refused deal takes no money
    }

    function test_RevertWhen_DealDoesNotExist() public {
        vm.expectRevert(PriceMatch.NoSuchDeal.selector);
        app.getDeal(0);
    }

    function test_BothPeopleCanFindTheirDeals() public {
        uint256 id = openDeal(1_000);
        assertEq(app.dealsOf(client)[0], id);
        assertEq(app.dealsOf(freelancer)[0], id);
        assertEq(app.dealsOf(stranger).length, 0);
    }
}
