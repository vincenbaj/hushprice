// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, ebool, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaMultiChainConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/// The one function we call on the encrypted dollar (an ERC-7984 token).
interface IConfidentialToken {
    function confidentialTransfer(address to, euint64 amount) external returns (euint64);
}

/// @title PriceMatch
/// @notice A client locks the most they would pay. One invited freelancer enters
///         the least they would accept. Both numbers are encrypted. If they fit,
///         the freelancer's price stays locked for the job and the rest goes back
///         to the client. If not, everything goes back. If they later disagree
///         about the work, a mediator they both accepted decides.
/// @dev Amounts are in the token's smallest unit: 1 dollar is 1_000_000.
contract PriceMatch is ZamaMultiChainConfig {
    enum Status {
        Open, // budget locked, waiting for the freelancer
        Answered, // compared. If they matched, the price is locked
        Delivered, // the freelancer says the work is done
        Disputed, // the client reported a problem
        Paid, // the locked money went to the freelancer
        Returned, // the locked money went back to the client
        Cancelled, // the client withdrew before an answer
        Contested, // the freelancer disagrees, so the mediator decides
        Split // half the locked money went to each side
    }

    struct Deal {
        // Public: anyone can read these.
        address client;
        address freelancer;
        address mediator; // proposed by the client, accepted by answering
        Status status;
        uint16 workDays; // time to deliver, counted from the answer
        uint64 deadline; // Answered: deliver by. Delivered: client reacts by. Disputed: freelancer reacts by. Contested: mediator decides by
        string title;
        // Encrypted: outsiders see only a reference, never the number.
        euint64 budget; // the most the client would pay. Really locked
        euint64 ask; // the least the freelancer would accept
        euint64 price; // the result: the ask if they match, 0 if they don't
    }

    uint256 public constant MAX_TITLE_LENGTH = 80;
    uint16 public constant MAX_WORK_DAYS = 365;
    uint64 public constant REVIEW_TIME = 7 days;
    uint64 public constant MEDIATION_TIME = 14 days;

    IConfidentialToken public immutable token;

    Deal[] private deals;
    mapping(address => uint256[]) private dealIds;

    event DealOpened(uint256 indexed id, address indexed client, address indexed freelancer);
    event StatusChanged(uint256 indexed id, Status status); // never says who matched

    error OnlyToken();
    error BadFreelancer();
    error BadMediator();
    error BadTitle();
    error BadWorkDays();
    error NoSuchDeal();
    error OnlyClient();
    error OnlyInvitedFreelancer();
    error OnlyMediator();
    error BadDecision();
    error NotPossibleNow();

    constructor(IConfidentialToken _token) {
        token = _token;
    }

    // --- Opening: send encrypted dollars to this contract ---

    /// @notice Runs when someone sends dollars here with the token's
    ///         confidentialTransferAndCall. That opens a deal in one transaction.
    /// @dev `amount` is what really arrived, so a client can't invent a budget. If
    ///      they own less than they typed, it is 0, and the deal can never match.
    /// @param data abi.encode(freelancer, mediator, title, workDays). All are public.
    function onConfidentialTransferReceived(address, address from, euint64 amount, bytes calldata data)
        external
        returns (ebool accepted)
    {
        if (msg.sender != address(token)) revert OnlyToken();
        (address freelancer, address mediator, string memory title, uint16 workDays) =
            abi.decode(data, (address, address, string, uint16));
        if (freelancer == address(0) || freelancer == from) revert BadFreelancer();
        if (mediator == address(0) || mediator == from || mediator == freelancer) revert BadMediator();
        if (bytes(title).length == 0 || bytes(title).length > MAX_TITLE_LENGTH) revert BadTitle();
        if (workDays == 0 || workDays > MAX_WORK_DAYS) revert BadWorkDays();

        FHE.allowThis(amount); // this contract compares it later
        FHE.allow(amount, from); // the client may read it back

        uint256 id = deals.length;
        Deal storage deal = deals.push();
        deal.client = from;
        deal.freelancer = freelancer;
        deal.mediator = mediator;
        deal.title = title;
        deal.workDays = workDays;
        deal.budget = amount;
        dealIds[from].push(id);
        dealIds[freelancer].push(id);
        dealIds[mediator].push(id);
        emit DealOpened(id, from, freelancer);

        accepted = FHE.asEbool(true); // tells the token to complete the transfer
        FHE.allowTransient(accepted, msg.sender);
    }

    /// @notice Withdraw a deal that has not been answered yet.
    function cancel(uint256 id) external {
        Deal storage deal = existing(id);
        if (msg.sender != deal.client) revert OnlyClient();
        if (deal.status != Status.Open) revert NotPossibleNow();
        setStatus(id, deal, Status.Cancelled);
        send(deal.client, deal.budget);
    }

    // --- Comparing ---

    /// @notice Answer with your encrypted minimum price. You get one try, because
    ///         repeated tries would let you work out the client's budget.
    ///         Answering also means you accept the deal's mediator.
    function answer(uint256 id, externalEuint64 encryptedAsk, bytes calldata proof) external {
        Deal storage deal = existing(id);
        if (msg.sender != deal.freelancer) revert OnlyInvitedFreelancer();
        if (deal.status != Status.Open) revert NotPossibleNow();
        setStatus(id, deal, Status.Answered);
        deal.deadline = uint64(block.timestamp) + uint64(deal.workDays) * 1 days;

        // A price of 0 is reserved for "no match", so the lowest ask is 1.
        euint64 ask = FHE.max(FHE.fromExternal(encryptedAsk, proof), 1);

        // "If the ask fits the budget, the price is the ask. Otherwise it is 0."
        // An ordinary "if" is impossible: the contract can't see the answer either.
        euint64 price = FHE.select(FHE.le(ask, deal.budget), ask, FHE.asEuint64(0));
        deal.ask = ask;
        deal.price = price;

        // Who may read what. This is the heart of the privacy.
        FHE.allowThis(ask);
        FHE.allow(ask, deal.freelancer); // the client never gets access to this
        FHE.allowThis(price);
        FHE.allow(price, deal.client);
        FHE.allow(price, deal.freelancer);

        // Give back what isn't needed. Without a match that is everything. The
        // same steps run either way, so outsiders can't tell the difference.
        send(deal.client, FHE.sub(deal.budget, price));
    }

    // --- Working and paying ---

    /// @notice The freelancer says the work is done. The client has 7 days to react.
    function markDelivered(uint256 id) external {
        Deal storage deal = existing(id);
        if (msg.sender != deal.freelancer) revert OnlyInvitedFreelancer();
        if (deal.status != Status.Answered) revert NotPossibleNow();
        setStatus(id, deal, Status.Delivered);
        deal.deadline = uint64(block.timestamp) + REVIEW_TIME;
    }

    /// @notice The client says something is wrong. The freelancer has 7 days to
    ///         react. If they stay silent, the client can take the money back.
    function dispute(uint256 id) external {
        Deal storage deal = existing(id);
        if (msg.sender != deal.client) revert OnlyClient();
        if (deal.status != Status.Delivered || block.timestamp > deal.deadline) revert NotPossibleNow();
        setStatus(id, deal, Status.Disputed);
        deal.deadline = uint64(block.timestamp) + REVIEW_TIME;
    }

    /// @notice The freelancer disagrees with the reported problem. The mediator
    ///         then has 14 days to decide. The two can still settle it themselves.
    function contest(uint256 id) external {
        Deal storage deal = existing(id);
        if (msg.sender != deal.freelancer) revert OnlyInvitedFreelancer();
        if (deal.status != Status.Disputed || block.timestamp > deal.deadline) revert NotPossibleNow();
        setStatus(id, deal, Status.Contested);
        deal.deadline = uint64(block.timestamp) + MEDIATION_TIME;
    }

    /// @notice The mediator ends a disagreement. The money can go only to the
    ///         freelancer (Paid), to the client (Returned), or half to each (Split).
    /// @dev The mediator is never allowed to decrypt the price, and doesn't need it.
    function decide(uint256 id, Status outcome) external {
        Deal storage deal = existing(id);
        if (msg.sender != deal.mediator) revert OnlyMediator();
        if (deal.status != Status.Contested || block.timestamp > deal.deadline) revert NotPossibleNow();
        if (outcome != Status.Paid && outcome != Status.Returned && outcome != Status.Split) revert BadDecision();
        settle(id, deal, outcome);
    }

    /// @notice If the mediator didn't decide in time, either side can split the
    ///         money in half, so it is never locked forever.
    function split(uint256 id) external {
        Deal storage deal = existing(id);
        bool undecided = deal.status == Status.Contested && block.timestamp > deal.deadline;
        if ((msg.sender != deal.client && msg.sender != deal.freelancer) || !undecided) revert NotPossibleNow();
        settle(id, deal, Status.Split);
    }

    /// @notice Send the locked money to the freelancer.
    /// @dev The client may do this at any time. The freelancer may do it only when
    ///      the client did not react to the delivery in time.
    function pay(uint256 id) external {
        Deal storage deal = existing(id);
        bool silent = deal.status == Status.Delivered && block.timestamp > deal.deadline;
        if (msg.sender != deal.client && !(msg.sender == deal.freelancer && silent)) revert NotPossibleNow();
        settle(id, deal, Status.Paid);
    }

    /// @notice Send the locked money back to the client.
    /// @dev The freelancer may do this at any time. The client may do it only when
    ///      the freelancer did not deliver, or react to a problem, in time.
    function giveBack(uint256 id) external {
        Deal storage deal = existing(id);
        bool waiting = deal.status == Status.Answered || deal.status == Status.Disputed;
        bool late = waiting && block.timestamp > deal.deadline;
        if (msg.sender != deal.freelancer && !(msg.sender == deal.client && late)) revert NotPossibleNow();
        settle(id, deal, Status.Returned);
    }

    // --- Reading ---

    /// @notice Everything about a deal. The three numbers come back as encrypted
    ///         references, which only the right people can decrypt.
    function getDeal(uint256 id) external view returns (Deal memory) {
        return existing(id);
    }

    /// @notice The deals someone opened, was invited to, or mediates, oldest first.
    function dealsOf(address person) external view returns (uint256[] memory) {
        return dealIds[person];
    }

    // --- Shared steps ---

    function existing(uint256 id) private view returns (Deal storage) {
        if (id >= deals.length) revert NoSuchDeal();
        return deals[id];
    }

    function setStatus(uint256 id, Deal storage deal, Status status) private {
        deal.status = status;
        emit StatusChanged(id, status);
    }

    /// The locked money leaves only once: afterwards the status is final.
    function settle(uint256 id, Deal storage deal, Status finalStatus) private {
        bool locked = deal.status == Status.Answered || deal.status == Status.Delivered
            || deal.status == Status.Disputed || deal.status == Status.Contested;
        if (!locked) revert NotPossibleNow();
        setStatus(id, deal, finalStatus);
        if (finalStatus == Status.Split) {
            euint64 half = FHE.div(deal.price, 2);
            send(deal.freelancer, half);
            send(deal.client, FHE.sub(deal.price, half)); // the rest, so nothing is lost to rounding
        } else {
            send(finalStatus == Status.Paid ? deal.freelancer : deal.client, deal.price);
        }
    }

    function send(address to, euint64 amount) private {
        FHE.allowTransient(amount, address(token)); // for this transaction only
        token.confidentialTransfer(to, amount);
    }
}
